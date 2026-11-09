// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState, type ReactNode } from "react";
import { IconPlayerPlay, IconPlayerPause, IconPlayerSkipForward, IconRoute } from "@tabler/icons-react";
import { useSceneMotion } from "./scene-motion.js";

export function LineageJourney({ steps }: { steps: { title: string; detail: ReactNode }[] }) {
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [reduce, setReduce] = useState(false);
  const focus = useRef<HTMLDivElement>(null);
  useSceneMotion(focus, step);
  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => { setReduce(preference.matches); setPlaying(false); };
    const pause = () => { if (document.hidden) setPlaying(false); };
    update();
    preference.addEventListener("change", update);
    document.addEventListener("visibilitychange", pause);
    return () => { preference.removeEventListener("change", update); document.removeEventListener("visibilitychange", pause); };
  }, []);
  useEffect(() => {
    if (!playing || reduce) return;
    const timer = window.setTimeout(() => {
      if (step === steps.length - 1) setPlaying(false);
      else setStep(step + 1);
    }, 1100);
    return () => window.clearTimeout(timer);
  }, [playing, reduce, step, steps.length]);
  return (
    <div className="lineage-story" data-step={step} data-playing={playing}>
      <div className="lineage-controls">
        <strong><IconRoute size={17} aria-hidden="true" />Từ phép đo đến hồ sơ</strong>
        <span>
          {!reduce && <button type="button" className="text-button" aria-pressed={playing}
            onClick={() => { if (!playing && step === steps.length - 1) setStep(0); setPlaying(!playing); }}>
            {playing ? <IconPlayerPause size={16} aria-hidden="true" /> : <IconPlayerPlay size={16} aria-hidden="true" />}
            {playing ? "Tạm dừng liên kết" : "Phát liên kết"}
          </button>}
          <button type="button" className="text-button" onClick={() => { setPlaying(false); setStep((step + 1) % steps.length); }}>
            <IconPlayerSkipForward size={16} aria-hidden="true" />Bước kế tiếp
          </button>
        </span>
      </div>
      <div className="lineage-rail" aria-hidden="true">
        <span style={{ transform: `translateX(${step * 100 / (steps.length - 1)}%)` }}><i /></span>
      </div>
      <ol className="lineage-path" aria-label="Liên kết phép đo, đợt cảnh báo và hồ sơ">
        {steps.map((item, index) => <li key={item.title}>
          <button type="button" aria-pressed={step === index} aria-controls="lineage-current"
            onClick={() => { setPlaying(false); setStep(index); }}>
            <strong>{item.title}</strong><small>{item.detail}</small>
          </button>
        </li>)}
      </ol>
      <div id="lineage-current" className="lineage-current" ref={focus} aria-live={playing ? "off" : "polite"}>
        <IconRoute size={16} aria-hidden="true" /><span>{steps[step]!.title} · {steps[step]!.detail}</span>
      </div>
    </div>
  );
}
