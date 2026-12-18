"use client"

// Scroll-in motion for the marketing pages: elements come into focus (blur -> sharp) instead of sliding.
// Respects prefers-reduced-motion (see globals.css).
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react"
import { cn } from "@/lib/utils"

export function useInView<T extends Element>(once = true) {
  const ref = useRef<T>(null)
  const [inView, setInView] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (typeof IntersectionObserver === "undefined") { setInView(true); return }
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { setInView(true); if (once) io.disconnect() } else if (!once) setInView(false)
    }, { rootMargin: "0px 0px -10% 0px" })
    io.observe(el)
    return () => io.disconnect()
  }, [once])
  return [ref, inView] as const
}

/** Track the cursor so `.spotlight` cards can light up under it. */
function trackSpot(e: MouseEvent<HTMLElement>) {
  const r = e.currentTarget.getBoundingClientRect()
  e.currentTarget.style.setProperty("--mx", `${e.clientX - r.left}px`)
  e.currentTarget.style.setProperty("--my", `${e.clientY - r.top}px`)
}

export function Reveal({ children, delay = 0, className, spotlight }: { children: ReactNode; delay?: number; className?: string; spotlight?: boolean }) {
  const [ref, inView] = useInView<HTMLDivElement>()
  return (
    <div ref={ref} data-in={inView} onMouseMove={spotlight ? trackSpot : undefined}
      style={{ "--reveal-delay": `${delay}ms` } as CSSProperties} className={cn("reveal", spotlight && "spotlight", className)}>
      {children}
    </div>
  )
}

/** A heading whose words come into focus one after another. */
export function WordReveal({ text, className, as: Tag = "h3", delay = 0 }: { text: string; className?: string; as?: "h1" | "h2" | "h3" | "h4"; delay?: number }) {
  const [ref, inView] = useInView<HTMLHeadingElement>()
  return (
    <Tag ref={ref} data-in={inView} aria-label={text} className={cn("word-reveal", className)} style={{ "--reveal-delay": `${delay}ms` } as CSSProperties}>
      {text.split(" ").map((w, i) => (
        <span key={i}><span aria-hidden className="w" style={{ "--i": i } as CSSProperties}>{w}</span>{" "}</span>
      ))}
    </Tag>
  )
}
