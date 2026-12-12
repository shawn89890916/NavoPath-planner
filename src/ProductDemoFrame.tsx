import { useEffect, useRef, useState } from "react";
import { featureNames, siteHref, type ProductPageEmbed } from "./productSite";
import type { Language } from "./types";
import ProductScreenshot from "./ProductScreenshot";
import "./product-demo-frame.css";

export type BetaDemoTimerRequest = { mode: "pomodoro" | "countdown" };

type DemoFrameProps = {
  feature: "execute" | "ai";
  lang: Language;
  embedded?: ProductPageEmbed;
  home?: {
    onReady: (ready: boolean) => void;
    timerRequest?: BetaDemoTimerRequest;
  };
};

export default function ProductDemoFrame({ feature, lang, home, embedded }: DemoFrameProps) {
  const onReady = home?.onReady;
  const timerRequest = home?.timerRequest;
  const forwardsPageScroll = Boolean(home || embedded);
  const portalScroller = embedded?.scroller;
  const closePortal = embedded?.close;
  const frame = useRef<HTMLIFrameElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  const zh = lang === "zh";

  useEffect(() => {
    const element = host.current;
    if (!element || mounted) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      setMounted(true);
    }, { rootMargin: "400px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, [mounted]);

  useEffect(() => {
    if (!mounted || status !== "loading") return;
    const timeout = window.setTimeout(() => setStatus("failed"), 15000);
    return () => window.clearTimeout(timeout);
  }, [mounted, status, attempt]);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let visible = false;
    const sendVisibility = () => frame.current?.contentWindow?.postMessage(
      { channel: "navopath-product-demo", type: "visibility", visible },
      location.origin,
    );
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sendVisibility();
    });
    observer.observe(element);
    const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0;
    let remainder = 0;
    let previousTime = 0;
    const stopScroll = () => { cancelAnimationFrame(raf); raf = 0; remainder = 0; previousTime = 0; };
    const scrollPage = (amount: number) => {
      const scroller = portalScroller?.current;
      if (scroller) {
        const before = scroller.scrollTop;
        scroller.scrollBy({ top: amount, behavior: "instant" });
        amount -= scroller.scrollTop - before;
      }
      if (Math.abs(amount) >= .5) window.scrollBy({ top: amount, behavior: "instant" });
    };
    const animateScroll = (now: number) => {
      const elapsed = previousTime ? Math.min(40, now - previousTime) : 16;
      previousTime = now;
      const step = Math.abs(remainder) < 2 ? remainder : remainder * (1 - Math.exp(-elapsed / 48));
      remainder -= step;
      scrollPage(step);
      if (remainder) raf = requestAnimationFrame(animateScroll);
      else stopScroll();
    };
    const receive = (event: MessageEvent) => {
      if (event.origin !== location.origin || event.source !== frame.current?.contentWindow || event.data?.channel !== "navopath-product-demo") return;
      if (event.data.type === "ready") {
        setStatus("ready");
        sendVisibility();
      }
      if (event.data.type === "error") setStatus("failed");
      if (event.data.type === "page-scroll" && forwardsPageScroll && Number.isFinite(event.data.deltaY)) {
        const delta = event.data.deltaY;
        if (event.data.input === "touch" || reduceMotion.matches) {
          stopScroll();
          scrollPage(delta);
        } else {
          remainder = Math.max(-1600, Math.min(1600, remainder + delta));
          if (!raf) raf = requestAnimationFrame(animateScroll);
        }
      }
      if (event.data.type === "escape") closePortal?.();
    };
    addEventListener("message", receive);
    addEventListener("wheel", stopScroll, { passive: true });
    return () => {
      observer.disconnect();
      removeEventListener("message", receive);
      removeEventListener("wheel", stopScroll);
      stopScroll();
    };
  }, [forwardsPageScroll, portalScroller, closePortal]);

  useEffect(() => {
    onReady?.(status === "ready");
  }, [onReady, status]);

  useEffect(() => {
    if (!timerRequest || status !== "ready") return;
    frame.current?.contentWindow?.postMessage(
      { channel: "navopath-product-demo", type: "open-timer", mode: timerRequest.mode },
      location.origin,
    );
    host.current?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    frame.current?.focus({ preventScroll: true });
  }, [timerRequest, status]);

  const presentation = home ? "home" : embedded ? "portal" : "full";
  const fallback = feature === "execute" ? "workspace" : feature;
  return <div className="np-product-window" ref={host}>
    {mounted && status !== "failed" && <iframe
      key={attempt}
      ref={frame}
      src={siteHref(`/product-demo/${feature}?lang=${lang}&presentation=${presentation}`)}
      title={feature === "execute" ? (zh ? "NavoPath 排程演示" : "NavoPath scheduling demo") : (zh ? "NavoPath 交互演示" : "NavoPath interactive demo")}
      tabIndex={status === "ready" ? undefined : -1}
      aria-hidden={status !== "ready" || undefined}
      onError={() => setStatus("failed")}
    />}
    <div className="np-demo-status" aria-hidden={!mounted || status === "ready" || undefined}>
      {!home && <ProductScreenshot feature={fallback} lang={lang} alt={featureNames[lang][fallback]} eager />}
      <div className="np-demo-loading-label">
        <span role="status">{status === "failed" ? (zh ? "试玩未能加载。" : "The demo couldn’t load.") : (zh ? "正在加载试玩…" : "Loading demo…")}</span>
        {status === "failed" && <>
          <button type="button" onClick={() => { setAttempt(value => value + 1); setStatus("loading"); }}>{zh ? "重试" : "Retry"}</button>
          {home && <a href="/app">{zh ? "打开网页版" : "Open web app"}</a>}
        </>}
      </div>
    </div>
  </div>;
}
