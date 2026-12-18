/**
 * Torcia Payment Proxy
 * ────────────────────
 * Server-to-server bridge to NepalPay and Fonepay merchant portals. Both block Node's TLS
 * fingerprint, so requests go through the OS curl binary.
 *
 *   NepalPay (merchant stores' customer payments):
 *     POST /api/trigger-nepalpay-qr          create a dynamic QR
 *     POST /api/verify-nepalpay-transaction  check whether a QR was paid
 *   Fonepay (Torcia subscription payments; Fonepay handlers shared with Byiora):
 *     POST /api/fonepay/trigger-qr
 *     POST /api/fonepay/verify-transaction
 *     POST /api/fonepay/verify-login
 *   GET  /health
 *
 * Security: every /api/* call needs the x-internal-secret header (timing-safe compare);
 * browser requests (Origin/Referer) are refused; bodies are capped at 64 KB; secrets are
 * masked in logs. Deploy on Render with render.yaml (binds 0.0.0.0:$PORT).
 */

const http = require('http');
const crypto = require('crypto');
const util = require('util');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const execFilePromise = util.promisify(execFile);

// Load .env / .env.local when run standalone (Render injects env vars directly).
for (const file of ['.env.local', '.env']) {
    try {
        const content = fs.readFileSync(path.resolve(__dirname, file), 'utf-8');
        for (const line of content.split(/\r?\n/)) {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith('#')) continue;
            const eq = trimmed.indexOf('=');
            if (eq === -1) continue;
            const key = trimmed.slice(0, eq).trim();
            let value = trimmed.slice(eq + 1).trim();
            if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
            if (!(key in process.env)) process.env[key] = value;
        }
    } catch { /* file not present */ }
}

const INTERNAL_SECRET = process.env.INTERNAL_API_SECRET;
if (!INTERNAL_SECRET || INTERNAL_SECRET.length < 32) {
    console.error('FATAL: INTERNAL_API_SECRET must be set (at least 32 characters). Generate one with:');
    console.error("  node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\"");
    process.exit(1);
}

/** Maximum request body (64 KB) to prevent memory exhaustion. */
const MAX_BODY_SIZE = 64 * 1024;

/** Cached bank sessions, keyed by provider:username. */
const sessionCache = {};
/** Last credentials per provider, so verify calls can re-login if a session expires. */
// Deliberately empty: this proxy serves many merchants, so it never remembers one merchant's
// bank credentials for a later request (Byiora's single-tenant credential vault is not used).
const credentialVault = Object.freeze({});

setInterval(() => {
    for (const key of Object.keys(sessionCache)) {
        const decoded = parseJwt(sessionCache[key]);
        if (decoded && decoded.exp && decoded.exp < Math.floor(Date.now() / 1000)) delete sessionCache[key];
    }
}, 10 * 60 * 1000).unref();

function sendJson(res, status, obj) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(obj));
}

// ── Shared utilities (from Byiora's payment proxy) ──────────────────────────

function maskSensitive(val) {
    if (!val || typeof val !== 'string') return '***';
    if (val.length <= 4) return '***';
    return val.slice(0, 2) + '*'.repeat(Math.min(val.length - 4, 6)) + val.slice(-2);
}

function parseJwt(token) {
    try {
        return JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString('utf8'));
    } catch (e) { return null; }
}

/**
 * Parses a payment time from Fonepay's report into epoch ms. Times without a timezone are treated as Nepal
 * time (Fonepay is a Nepali gateway and its portal shows NPT). Returns null when there is no usable time.
 */
function parseFonepayTime(value) {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value === 'number') return value > 1e12 ? value : value * 1000;
    let s = String(value).trim();
    if (/^\d{13}$/.test(s)) return Number(s);
    if (/^\d{10}$/.test(s)) return Number(s) * 1000;
    if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(s)) s = s.replace(' ', 'T') + '+05:45';
    const ms = new Date(s).getTime();
    return isNaN(ms) ? null : ms;
}

function getNepalDate(offsetDays = 0, baseDate = null) {
    const d = baseDate ? new Date(baseDate) : new Date();
    const targetMs = (isNaN(d.getTime()) ? Date.now() : d.getTime()) + (offsetDays * 24 * 60 * 60 * 1000);
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(new Date(targetMs));
}

/**
 * Make an HTTP request to a banking API via curl.
 * Uses execFile (NOT exec) to avoid shell injection and reduce overhead.
 */
async function makeBankRequest(url, payload, token = null, method = 'POST') {
    const args = [
        '-s', '-X', method, url,
        '-H', 'Content-Type: application/json',
        '-H', 'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
    ];

    if (token) {
        args.push('-H', `Authorization: Bearer ${token}`);
    }

    if (method === 'POST' && payload) {
        args.push('-d', JSON.stringify(payload));
    }

    try {
        const { stdout } = await execFilePromise('curl', args);
        const trimmed = stdout.trim();
        if (!trimmed) return null;

        const jsonStart = trimmed.indexOf('{');
        if (jsonStart > 0) {
            return JSON.parse(trimmed.substring(jsonStart));
        }
        return JSON.parse(trimmed);
    } catch (e) {
        throw new Error("Bank request failed (curl): " + e.message + " | RAW OUTPUT: " + (typeof trimmed !== 'undefined' ? trimmed : ""));
    }
}

/**
 * Make a curl request that returns both headers and body (for Fonepay auth).
 * Returns the raw stdout for header extraction.
 */
async function makeBankRequestWithHeaders(url, payload) {
    const args = [
        '-s', '-i', '-X', 'POST', url,
        '-H', 'Content-Type: application/json',
        '-d', JSON.stringify(payload)
    ];

    const { stdout } = await execFilePromise('curl', args);
    return stdout;
}

/**
 * Extract Bearer token from raw curl response headers.
 */
function extractBearerToken(rawResponse) {
    const lines = rawResponse.split('\r\n');
    for (const line of lines) {
        if (line.toLowerCase().startsWith('authorization: bearer')) {
            return line.substring(22).trim();
        }
    }
    return null;
}

// ── Shared State ─────────────────────────────────────────────────────────────

// Active Fonepay WebSocket connections: Map<transactionId, WebSocket>
const activeFonepayWS = new Map();

// Callback URL for Fonepay WS events (set via env or default)
const CALLBACK_SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';

/**
 * Start a Fonepay WebSocket listener for a specific transaction.
 * Connects to the websocketId URL returned by Fonepay's receivePayment API.
 * Handles both intermediate QR_SCANNED events and final payment VERIFIED/PAID events.
 */
function startFonepayWebSocket(websocketUrl, transactionId, validationTraceId) {
    if (!websocketUrl || !transactionId) return;

    // Close existing WS for this transaction if any
    if (activeFonepayWS.has(transactionId)) {
        try { activeFonepayWS.get(transactionId).close(); } catch (e) {}
        activeFonepayWS.delete(transactionId);
    }

    console.log(`[WS] Opening Fonepay WebSocket for ${transactionId}`);

    try {
        const WebSocketClient = globalThis.WebSocket || (typeof WebSocket !== 'undefined' ? WebSocket : require('ws'));
        const ws = new WebSocketClient(websocketUrl);

        // Auto-close after 6 minutes (safety timeout)
        const timeout = setTimeout(() => {
            console.log(`[WS] Timeout reached for ${transactionId}, closing`);
            try { ws.close(); } catch (e) {}
            activeFonepayWS.delete(transactionId);
        }, 6 * 60 * 1000);

        ws.onopen = () => {
            console.log(`[WS] ✅ Connected to Fonepay WS for ${transactionId}`);
        };

        ws.onmessage = async (event) => {
            try {
                const raw = typeof event.data === 'string' ? event.data : event.data.toString();

                let msg = {};
                try {
                    msg = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
                } catch (e) {
                    console.error(`[WS] JSON parse error for ${transactionId}:`, e.message);
                    return;
                }

                let txStatus = msg.transactionStatus;
                if (typeof txStatus === 'string') {
                    try { txStatus = JSON.parse(txStatus); } catch (e) {}
                }

                // Fonepay's payment message carries transactionStatus.paymentSuccess === true ("Request Complete").
                const isPaid = (txStatus && (txStatus.paymentSuccess === true || (txStatus.success === true && (txStatus.message === "SUCCESS" || txStatus.message === "PAID" || txStatus.status === "SUCCESS")))) || msg.paymentSuccess === true || msg.status === "SUCCESS" || msg.event === "PAID" || msg.event === "SUCCESS";

                const isQrScanned = !isPaid && (
                    (txStatus && (txStatus.qrVerified === true || txStatus.message === "VERIFIED" || txStatus.status === "VERIFIED" || txStatus.isScanned === true)) ||
                    msg.qrVerified === true ||
                    msg.event === "QR_SCANNED" ||
                    msg.event === "SCANNED" ||
                    msg.event === "VERIFIED" ||
                    msg.status === "VERIFIED"
                );

                // Shape only (field names + flags), no amounts or customer data: lets us confirm Fonepay's format.
                console.log(`[WS] Message for ${transactionId}: keys=${Object.keys(msg || {}).join(",")} status=${txStatus && typeof txStatus === 'object' ? JSON.stringify({ keys: Object.keys(txStatus), message: txStatus.message, success: txStatus.success, paymentSuccess: txStatus.paymentSuccess, qrVerified: txStatus.qrVerified }) : typeof txStatus}`);

                const webhookUrl = `${CALLBACK_SITE_URL}/api/billing/fonepay-ws`;
                const secret = INTERNAL_SECRET || process.env.INTERNAL_API_SECRET;

                try {
                    const resp = await fetch(webhookUrl, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'x-internal-secret': secret
                        },
                        body: JSON.stringify({
                            transactionId,
                            validationTraceId,
                            provider: 'fonepay',
                            event: isPaid ? 'PAID' : (isQrScanned ? 'QR_SCANNED' : undefined),
                            fonepayData: msg
                        })
                    });
                    console.log(`[WS] Webhook called for ${transactionId} (isPaid: ${isPaid}, isQrScanned: ${isQrScanned})`);
                } catch (e) {
                    console.error(`[WS] Webhook call failed for ${transactionId}:`, e.message);
                }

                if (isPaid) {
                    console.log(`[WS] 🎉 PAYMENT VERIFIED for ${transactionId}!`);
                    clearTimeout(timeout);
                    try { ws.close(); } catch (e) {}
                    activeFonepayWS.delete(transactionId);
                }
            } catch (e) {
                console.error(`[WS] Error processing message for ${transactionId}:`, e.message);
            }
        };

        ws.onerror = (err) => {
            console.error(`[WS] ❌ Error for ${transactionId}:`, err?.message || 'Unknown error');
        };

        ws.onclose = () => {
            console.log(`[WS] Connection closed for ${transactionId}`);
            clearTimeout(timeout);
            activeFonepayWS.delete(transactionId);
        };

        activeFonepayWS.set(transactionId, ws);
    } catch (e) {
        console.error(`[WS] Failed to open WebSocket for ${transactionId}:`, e.message);
    }
}

async function fonepayLogin(userKey, password) {
    const loginPayload = { username: userKey, password: password.trim(), secretKey: "", otpCode: "", recaptcha: "" };
    const rawResponse = await makeBankRequestWithHeaders(
        'https://merchantapi.fonepay.com/authentication/login',
        loginPayload
    );
    const accessToken = extractBearerToken(rawResponse);
    if (accessToken) {
        sessionCache[`fonepay:${userKey}`] = accessToken;
    }
    return accessToken;
}

// ── NepalPay ─────────────────────────────────────────────────────────────────

const NEPALPAY_BASE = 'https://business.nepalpay.com.np/backend/api';

function validNepalPaySession(token) {
    const decoded = token ? parseJwt(token) : null;
    return decoded && decoded.exp && decoded.exp > Math.floor(Date.now() / 1000) + 300 ? decoded : null;
}

async function nepalPaySession(username, password, dbToken) {
    const userKey = `nepalpay:${username}`;
    let decoded = validNepalPaySession(dbToken);
    if (decoded) { sessionCache[userKey] = dbToken; return { token: dbToken, merchantCode: decoded.merchantCode }; }
    decoded = validNepalPaySession(sessionCache[userKey]);
    if (decoded) return { token: sessionCache[userKey], merchantCode: decoded.merchantCode };

    console.log(`>>> NEPALPAY LOGIN for ${maskSensitive(username)}`);
    const login = await makeBankRequest(`${NEPALPAY_BASE}/auth/signin`, { username, password });
    if (!login || login.status !== 'SUCCESS' || !login.data?.accessToken) return null;
    const token = login.data.accessToken;
    sessionCache[userKey] = token;
    return { token, merchantCode: parseJwt(token)?.merchantCode };
}

async function handleNepalPayTriggerQR(body, res) {
    try {
        const parsed = JSON.parse(body);
        const username = String(parsed.username || '').trim();
        const password = String(parsed.password || '').trim();
        const amount = parseInt(parsed.amount, 10);
        if (!username || !password || !Number.isFinite(amount) || amount <= 0 || amount > 1000000) {
            return sendJson(res, 400, { success: false, message: 'Invalid request' });
        }
        // (multi-tenant: credentials are never cached across requests)
        const session = await nepalPaySession(username, password, parsed.token);
        if (!session) return sendJson(res, 200, { success: false, message: 'Login failed. Check credentials.' });

        // A short random suffix keeps remarks unique so wallet apps don't flag duplicate payments.
        const remarks = String(parsed.remarks || 'Order').slice(0, 40) + ' ' + crypto.randomBytes(3).toString('hex').toUpperCase();
        const qrData = await makeBankRequest(`${NEPALPAY_BASE}/nqr/generate`, {
            merchantCode: session.merchantCode,
            storeLabel: '',
            terminal: '',
            amount,
            remarks,
            userDetail: { user: username, identificationCode: session.merchantCode, subIdentificationCode: session.merchantCode },
        }, session.token);

        if (qrData && qrData.status === 'SUCCESS') {
            console.log(`✅ NEPALPAY QR generated (Rs. ${amount})`);
            return sendJson(res, 200, {
                success: true,
                qrString: qrData.data.qrString,
                validationTraceId: qrData.data.validationTraceId || qrData.data.qrId,
            });
        }
        console.log('❌ NEPALPAY QR failed:', qrData && qrData.status);
        return sendJson(res, 200, { success: false, message: 'QR Generation Failed' });
    } catch (err) {
        console.error('🚨 NEPALPAY QR error:', err.message.split('| RAW OUTPUT')[0]);
        return sendJson(res, 500, { success: false, message: 'Payment service error' });
    }
}

async function handleNepalPayVerifyTransaction(body, res) {
    try {
        const parsed = JSON.parse(body);
        const traceId = String(parsed.nqrTxnId || '').trim();
        const username = String(parsed.username || credentialVault.nepalpay?.username || '').trim();
        const password = String(parsed.password || credentialVault.nepalpay?.password || '').trim();
        if (!traceId || !username || !password) return sendJson(res, 400, { success: false, message: 'Invalid request' });

        const session = await nepalPaySession(username, password, parsed.sessionToken);
        if (!session) return sendJson(res, 200, { success: false, message: 'Login failed' });

        const today = getNepalDate(0);
        const listData = await makeBankRequest(`${NEPALPAY_BASE}/report/transaction/list?_cb=${Date.now()}`, {
            merchantCode: session.merchantCode,
            fromDate: getNepalDate(-1),
            toDate: today,
            storeLabel: '', terminal: '', nqrTxnId: '', payerMobileNumber: '', issuerNetwork: '',
            userDetail: { user: username, identificationCode: session.merchantCode, subIdentificationCode: session.merchantCode },
            pageable: { currentPage: 1, rowPerPage: 50, paginated: true, enable: true },
        }, session.token);

        const rows = listData && listData.status === 'SUCCESS' && Array.isArray(listData.data?.result) ? listData.data.result : [];
        // The id we hand out is the QR's validationTraceId; match it exactly.
        const match = rows.find((t) => t.validationTraceId === traceId);
        if (match) {
            console.log(`✅ NEPALPAY payment found for trace ${maskSensitive(traceId)}`);
            return sendJson(res, 200, {
                success: true,
                data: {
                    status: 'SUCCESS',
                    txnId: match.nqrTxnId || match.transactionId || match.instructionId,
                    paidAmount: match.amount || match.txnAmount,
                },
            });
        }
        return sendJson(res, 200, { success: false, message: 'Transaction not found in list yet', data: null });
    } catch (err) {
        console.error('🚨 NEPALPAY verify error:', err.message.split('| RAW OUTPUT')[0]);
        return sendJson(res, 500, { success: false, message: 'Payment service error' });
    }
}


// ── Fonepay (from Byiora's payment proxy) ───────────────────────────────────

// Fonepay: Verify Login
async function handleFonepayVerifyLogin(body, res) {
    try {
        const { username, password } = JSON.parse(body);
        const userKey = username.trim();

        console.log(`\n>>> [FONEPAY] VERIFYING LOGIN FOR ${maskSensitive(userKey)}`);

        // First check if login is valid via body response
        const loginData = await makeBankRequest(
            'https://merchantapi.fonepay.com/authentication/login',
            { username: userKey, password: password.trim(), secretKey: "", otpCode: "", recaptcha: "" }
        );

        if (!loginData || !loginData.navigationResponse) {
            console.log("❌ Login Rejected");
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, message: "Login failed. Check credentials." }));
            return;
        }

        console.log("✅ Login Verified Successfully!");

        // Now do the login again with -i to extract the auth header token
        await fonepayLogin(userKey, password);

        // Cache credentials in vault for session token architecture
        // (multi-tenant: credentials are never cached across requests)
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, message: "Credentials valid" }));
    } catch (err) {
        console.error("🚨 CRASH:", err.message);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, message: "Internal server error" }));
    }
}

// Fonepay: Trigger QR
async function handleFonepayTriggerQR(body, res) {
    try {
        const { username, password, amount, remarks } = JSON.parse(body);
        const userKey = username.trim();

        // Cache credentials in vault for session token architecture
        // (multi-tenant: credentials are never cached across requests)
        let accessToken = sessionCache[`fonepay:${userKey}`];

        if (!accessToken) {
            console.log(`\n>>> FONEPAY LOGIN for ${maskSensitive(userKey)}...`);
            accessToken = await fonepayLogin(userKey, password);

            if (!accessToken) {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, message: "Login failed" }));
                return;
            }
        }

        // 1. Fetch Terminal ID
        let terminalData = await makeBankRequest(
            'https://merchantapi.fonepay.com/merchantInfo/fetchSubmerchantTerminalList',
            null,
            accessToken,
            'GET'
        );

        let terminalId = null;
        if (terminalData && terminalData.subMerchantLists && terminalData.subMerchantLists[0]) {
            terminalId = terminalData.subMerchantLists[0].terminalLists[0].id;
        }

        // If it fails, the cached token might be expired! Let's clear cache and retry ONCE.
        if (!terminalId) {
            console.log("⚠️ Fonepay token likely expired. Retrying login...");
            delete sessionCache[`fonepay:${userKey}`];
            accessToken = await fonepayLogin(userKey, password);
            
            if (accessToken) {
                terminalData = await makeBankRequest(
                    'https://merchantapi.fonepay.com/merchantInfo/fetchSubmerchantTerminalList',
                    null,
                    accessToken,
                    'GET'
                );
                if (terminalData && terminalData.subMerchantLists && terminalData.subMerchantLists[0]) {
                    terminalId = terminalData.subMerchantLists[0].terminalLists[0].id;
                }
            }
        }

        if (!terminalId) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, message: "Terminal ID not found for this merchant. (Token may be invalid)" }));
            return;
        }

        console.log(`>>> GENERATING FONEPAY QR FOR Rs. ${amount}`);

        // Append a random short ID to remarks to guarantee uniqueness.
        const uniqueId = crypto.randomBytes(4).toString('hex').toUpperCase();
        const safeRemarks = ((remarks || "Order") + " " + uniqueId).substring(0, 20);

        const qrPayload = {
            selectTerminal: terminalId,
            billId: safeRemarks,
            amount: amount.toString(),
            terminalId: terminalId,
            qrType: "FONEPAY"
        };

        const qrData = await makeBankRequest(
            'https://merchantapi.fonepay.com/merchantQr/receivePayment',
            qrPayload,
            accessToken
        );

        if (qrData && qrData.qrMessage) {
            console.log("✅ FONEPAY QR GENERATED!");

            // Start WebSocket listener for real-time payment notification
            // This is fire-and-forget — does NOT block QR response
            const wsUrl = qrData.websocketId;
            // The transactionId from the request body (our internal ID from `remarks`)
            const parsed = JSON.parse(body);
            const internalTxnId = parsed.transactionId || safeRemarks;
            if (wsUrl) {
                startFonepayWebSocket(wsUrl, internalTxnId, safeRemarks);
            }

            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
                success: true,
                qrString: qrData.qrMessage,
                validationTraceId: safeRemarks, // Use the billId as the trace
                websocketId: qrData.websocketId
            }));
        } else {
            console.log("❌ Fonepay QR Generation Failed");
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, message: "Fonepay QR Generation Failed" }));
        }

    } catch (err) {
        console.error("🚨 CRASH:", err.message);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, message: "Internal server error" }));
    }
}

// Fonepay: Verify Transaction
async function handleFonepayVerifyTransaction(body, res) {
    try {
        const parsed = JSON.parse(body);
        const { nqrTxnId, phoneNumber, bankReference, amount, remarks, orderCreatedAt } = parsed;
        // Session Token Architecture: Accept sessionToken OR username/password, fall back to credential vault
        let username = parsed.username ? parsed.username.trim() : null;
        let password = parsed.password ? parsed.password.trim() : null;

        const rawRef = String(bankReference || phoneNumber || "").trim();
        const maskedRef = rawRef ? '***' + rawRef.slice(-4) : 'N/A';
        console.log(`\n🔍 [FONEPAY VERIFY] order: ${remarks || 'N/A'}, ref: ${maskedRef}, amount: ${amount}`);

        let accessToken = null;

        // 1. Try session token from request (preferred — no credentials needed)
        if (parsed.sessionToken) {
            // Fonepay tokens are opaque (not JWT), so just use directly
            accessToken = parsed.sessionToken;
        }

        // 2. Try in-memory session cache
        if (!accessToken) {
            const resolvedUser = username || (credentialVault['fonepay'] && credentialVault['fonepay'].username);
            if (resolvedUser && sessionCache[`fonepay:${resolvedUser}`]) {
                accessToken = sessionCache[`fonepay:${resolvedUser}`];
                if (!username) username = resolvedUser;
            }
        }

        // 3. Re-login using credential vault or provided credentials
        if (!accessToken) {
            if (!username || !password) {
                const vaultCreds = credentialVault['fonepay'];
                if (vaultCreds) {
                    username = vaultCreds.username;
                    password = vaultCreds.password;
                    console.log(`🔑 [FONEPAY] Using credential vault for re-login`);
                } else {
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, sessionExpired: true, message: "Session expired. Please retry." }));
                    return;
                }
            }

            accessToken = await fonepayLogin(username, password);
            if (!accessToken) {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, message: "Login failed" }));
                return;
            }
            // Refresh vault with working credentials
            // (multi-tenant: credentials are never cached across requests)
        }

        const todayNpt = getNepalDate(0);
        let fromDate = todayNpt;
        let toDate = todayNpt;

        if (orderCreatedAt) {
            const orderDateNpt = getNepalDate(0, orderCreatedAt);
            fromDate = orderDateNpt;
        } else {
            const nowNptHours = parseInt(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kathmandu', hour: 'numeric', hour12: false }).format(new Date()));
            if (nowNptHours < 6) {
                fromDate = getNepalDate(-1);
            }
        }

        console.log(`📅 [FONEPAY] Querying settlement range (NPT): ${fromDate} to ${toDate}`);

        // Using the Settlement Report API
        const reportUrl = `https://merchantapi.fonepay.com/report/merchant-Settlement-report?pageNumber=1&pageSize=50&fromTransmissionDateTime=${fromDate}&toTransmissionDateTime=${toDate}`;

        const listData = await makeBankRequest(
            reportUrl,
            { id: null, type: null },
            accessToken
        );

        if (listData && listData.searchedDataList && Array.isArray(listData.searchedDataList)) {
            console.log(`🔍 [VERIFY RESPONSE]: fetched ${listData.searchedDataList.length} settlement items`);

            const resultArr = listData.searchedDataList;
            const searchBillId = nqrTxnId || remarks;
            
            const cleanDigitsRef = rawRef.replace(/\D/g, "");
            const isManualVerification = rawRef.length >= 6;
            const isPhoneFormat = cleanDigitsRef.length === 10 && (cleanDigitsRef.startsWith("98") || cleanDigitsRef.startsWith("97") || cleanDigitsRef.startsWith("96"));

            const expectedAmount = (amount !== undefined && amount !== null) ? Math.round(parseFloat(String(amount).replace(/,/g, ''))) : 0;

            // A manual claim's reference may point at a payment made before this order existed: that can't be
            // this order's payment, so it is held for staff review instead of being accepted.
            const orderCreatedMsForClaim = orderCreatedAt ? new Date(orderCreatedAt).getTime() : NaN;
            let paidBeforeOrderTxn = null;

            // ====================================================================
            // TIER 1: EXACT MATCH (Standard Bill ID / Remarks OR Bank Txn ID / Phone)
            // ====================================================================
            let matchingTxn = resultArr.find(txn => {
                const isSuccess = txn.paymentStatus === "Success" || txn.status === "SUCCESS" || txn.status === "Success";
                if (!isSuccess) return false;

                // 1. AMOUNT CHECK:
                const rawAmount = txn.transactionAmount || txn.amount || "0";
                const paidAmount = Math.round(parseFloat(String(rawAmount).replace(/,/g, '')));
                if (expectedAmount > 0 && paidAmount < expectedAmount) {
                    return false; // Underpayment -> REJECT
                }

                // 2. Exact Tracking Match (Bill ID or Remarks/Order ID)
                const isTrackingMatch = searchBillId && (
                    txn.billId === searchBillId || 
                    txn.remarks1 === searchBillId || 
                    (txn.remarks1 && txn.remarks1.includes(searchBillId))
                );

                if (isManualVerification) {
                    // PILLAR 2: Check if rawRef matches Bank Transaction ID or Retrieval Reference Number (from receipt)
                    const txnBankId = String(txn.fonepayTransactionId || txn.id || "").trim();
                    const txnRrn = String(txn.retrievalReferenceNumber || txn.rrn || "").trim();
                    const txnPrn = String(txn.prnNumber || txn.prn || "").trim();

                    const isBankRefMatch = rawRef.length >= 6 && (
                        (txnBankId && (txnBankId === rawRef || txnBankId === cleanDigitsRef)) ||
                        (txnRrn && (txnRrn === rawRef || txnRrn === cleanDigitsRef)) ||
                        (txnPrn && (txnPrn === rawRef || txnPrn === cleanDigitsRef))
                    );

                    if (isBankRefMatch) {
                        // The row carries this order's own bill ID: it is this QR's payment, whatever the time.
                        if (isTrackingMatch) {
                            console.log(`🎯 [FONEPAY] Bank Receipt Ref matched (with order bill ID): ${maskedRef}`);
                            return true;
                        }
                        const paidMs = parseFonepayTime(txn.dateTransmissionDateTime || txn.transmissionDateTime || txn.paymentDate || txn.createdDate);
                        if (paidMs !== null && !isNaN(orderCreatedMsForClaim) && paidMs < orderCreatedMsForClaim - 60 * 1000) {
                            console.log(`🟠 [FONEPAY] Bank Receipt Ref ${maskedRef} is for a payment made before the order was created; holding for review`);
                            paidBeforeOrderTxn = txn;
                            return false;
                        }
                        console.log(`🎯 [FONEPAY] Bank Receipt Ref matched: ${maskedRef}`);
                        return true;
                    }

                    // Check Phone Match if input is 10-digit phone
                    if (isPhoneFormat) {
                        const txnPhoneRaw = txn.initiator || txn.mobileNumber || txn.payerMobileNumber || txn.customerMobileNumber || txn.mobileNo || "";
                        const cleanTxnPhone = txnPhoneRaw.replace(/\D/g, "");
                        const isPhoneMatch = cleanTxnPhone.length >= 10 && cleanTxnPhone.endsWith(cleanDigitsRef.slice(-10));

                        if (isPhoneMatch && isTrackingMatch) {
                            return true;
                        }
                    }

                    return false;
                } else {
                    // Active checkout polling
                    return isTrackingMatch;
                }
            });

            // ====================================================================
            // TIER 2: STRIPPED-REMARKS CANDIDATE (YONO SBI / stripped apps)
            // Never auto-fulfilled: amount + time is not proof of which order was
            // paid, so the candidate goes to manual reconciliation.
            // ====================================================================
            let reviewTxn = null;
            if (!matchingTxn && !isManualVerification && expectedAmount > 0 && orderCreatedAt) {
                const orderCreatedMs = new Date(orderCreatedAt).getTime();
                if (!isNaN(orderCreatedMs)) {
                    const windowStartMs = orderCreatedMs - (60 * 1000); // 1 min clock drift
                    const windowEndMs = orderCreatedMs + (6 * 60 * 1000); // 5m checkout + 1m grace

                    reviewTxn = resultArr.find(txn => {
                        const isSuccess = txn.paymentStatus === "Success" || txn.status === "SUCCESS" || txn.status === "Success";
                        if (!isSuccess) return false;

                        // 1. Exact Amount Match
                        const rawAmount = txn.transactionAmount || txn.amount || "0";
                        const paidAmount = Math.round(parseFloat(String(rawAmount).replace(/,/g, '')));
                        if (paidAmount !== expectedAmount) return false;

                        // 2. Stripped Remarks Verification: must be null, empty, or equal to amount (e.g. "1360")
                        const r1 = txn.remarks1 ? String(txn.remarks1).trim() : "";
                        const isStripped = !r1 || r1 === "null" || r1 === "N/A" || r1 === String(expectedAmount);
                        if (!isStripped) {
                            // Contains another order's distinct ID -> REJECT to avoid collisions
                            return false;
                        }

                        // 3. Time Window Check (must have occurred during active 5-min checkout)
                        const txnTimeStr = txn.dateTransmissionDateTime || txn.transmissionDateTime || txn.paymentDate || txn.createdDate;
                        if (txnTimeStr) {
                            const txnTimeMs = new Date(txnTimeStr).getTime();
                            if (!isNaN(txnTimeMs)) {
                                const inWindow = txnTimeMs >= windowStartMs && txnTimeMs <= windowEndMs;
                                if (inWindow) {
                                    console.log(`⚡ [FONEPAY SMART FALLBACK] Matched stripped-remarks payment within active window`);
                                    return true;
                                }
                            }
                        }

                        return false;
                    });
                }
            }

            if (!matchingTxn && reviewTxn) {
                console.log(`🟡 [FONEPAY] Stripped-remarks candidate parked for manual review`);
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    success: false,
                    needsReview: true,
                    message: "Possible stripped-remarks payment found; requires manual reconciliation",
                    data: {
                        bankTxnId: reviewTxn.fonepayTransactionId || reviewTxn.retrievalReferenceNumber || reviewTxn.id,
                        paidAmount: reviewTxn.transactionAmount || reviewTxn.amount,
                        paymentDate: reviewTxn.dateTransmissionDateTime || reviewTxn.transmissionDateTime || reviewTxn.paymentDate
                    }
                }));
                return;
            }

            if (!matchingTxn && paidBeforeOrderTxn) {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    success: false,
                    needsReview: true,
                    reason: "paid_before_order",
                    message: "The reference matches a payment made before this order was created; requires manual review",
                    data: {
                        bankTxnId: paidBeforeOrderTxn.fonepayTransactionId || paidBeforeOrderTxn.retrievalReferenceNumber || paidBeforeOrderTxn.id,
                        paidAmount: paidBeforeOrderTxn.transactionAmount || paidBeforeOrderTxn.amount,
                        paymentDate: paidBeforeOrderTxn.dateTransmissionDateTime || paidBeforeOrderTxn.transmissionDateTime || paidBeforeOrderTxn.paymentDate
                    }
                }));
                return;
            }

            if (matchingTxn) {
                const resolvedTxnId = matchingTxn.fonepayTransactionId || matchingTxn.id;
                const resolvedBankTxnId = matchingTxn.fonepayTransactionId || matchingTxn.retrievalReferenceNumber || matchingTxn.id;
                console.log(`✅ [VERIFY] MATCH FOUND! Txn ID: ${maskSensitive(String(resolvedTxnId))}`);
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    success: true,
                    data: {
                        status: "SUCCESS",
                        txnId: resolvedTxnId,
                        bankTxnId: resolvedBankTxnId,
                        paidAmount: matchingTxn.transactionAmount || matchingTxn.amount,
                        paymentDate: matchingTxn.dateTransmissionDateTime || matchingTxn.transmissionDateTime || matchingTxn.paymentDate
                    }
                }));
                return;
            } else {
                console.log(`⏳ [VERIFY] No match found yet for ${remarks || nqrTxnId || 'N/A'}`);
                // Diagnostics: rows with this exact amount show how the payer's bank app filled the tracking
                // fields (so a remarks format we don't recognise can be fixed). Bill IDs are ours; remarks are cut short.
                if (expectedAmount > 0) {
                    const sameAmount = resultArr.filter(txn => Math.round(parseFloat(String(txn.transactionAmount || txn.amount || "0").replace(/,/g, ''))) === expectedAmount);
                    if (sameAmount.length) {
                        console.log(`🔎 [VERIFY] ${sameAmount.length} report row(s) at Rs ${expectedAmount} for ${remarks || 'N/A'}: ` +
                            JSON.stringify(sameAmount.slice(0, 5).map(t => ({
                                billId: t.billId ?? null,
                                remarks1: t.remarks1 ? String(t.remarks1).slice(0, 25) : null,
                                status: t.paymentStatus || t.status || null,
                                at: t.dateTransmissionDateTime || t.transmissionDateTime || t.paymentDate || null,
                                keys: Object.keys(t).length,
                            }))));
                    }
                }
            }
        }

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, message: "Transaction not found in list yet", data: null }));

    } catch (err) {
        console.error("🚨 VERIFY CRASH:", err.message);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, message: "Internal server error" }));
    }
}

// ── Routing ──────────────────────────────────────────────────────────────────

const ROUTE_TABLE = {
    '/api/trigger-nepalpay-qr': handleNepalPayTriggerQR,
    '/api/nepalpay/trigger-qr': handleNepalPayTriggerQR,
    '/api/verify-nepalpay-transaction': handleNepalPayVerifyTransaction,
    '/api/nepalpay/verify-transaction': handleNepalPayVerifyTransaction,
    '/api/fonepay/verify-login': handleFonepayVerifyLogin,
    '/api/fonepay/trigger-qr': handleFonepayTriggerQR,
    '/api/fonepay/verify-transaction': handleFonepayVerifyTransaction,
};

function secretMatches(provided) {
    const a = Buffer.from(typeof provided === 'string' ? provided : '');
    const b = Buffer.from(INTERNAL_SECRET);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const server = http.createServer((req, res) => {
    const url = (req.url || '').split('?')[0];

    if (req.method === 'GET' && (url === '/' || url === '/health')) return sendJson(res, 200, { status: 'ok' });

    // Server-to-server only: refuse anything a browser sends.
    if (req.headers.origin || req.headers.referer || req.method === 'OPTIONS') return sendJson(res, 403, { success: false, message: 'Forbidden' });
    if (!secretMatches(req.headers['x-internal-secret'])) return sendJson(res, 403, { success: false, message: 'Forbidden' });

    const handler = req.method === 'POST' ? ROUTE_TABLE[url] : null;
    if (!handler) return sendJson(res, 404, { success: false, message: 'Not found' });

    let body = '';
    let size = 0;
    let aborted = false;
    req.on('data', (chunk) => {
        size += chunk.length;
        if (size > MAX_BODY_SIZE && !aborted) {
            aborted = true;
            sendJson(res, 413, { success: false, message: 'Payload too large' });
            req.destroy();
            return;
        }
        if (!aborted) body += chunk;
    });
    req.on('end', () => { if (!aborted) handler(body, res); });
});

// On Render the proxy is its own public service ($PORT). Anywhere else (local, Railway alongside
// Next.js) it stays on loopback so it is never exposed and never takes the web app's $PORT.
const ON_RENDER = !!process.env.RENDER;
const PORT = ON_RENDER ? process.env.PORT : (process.env.PAYMENT_PROXY_PORT || 3001);
const HOST = ON_RENDER ? '0.0.0.0' : '127.0.0.1';
server.listen(PORT, HOST, () => {
    console.log(`\n🏦 Torcia payment proxy on ${HOST}:${PORT} (NepalPay + Fonepay, secret required)\n`);
});
