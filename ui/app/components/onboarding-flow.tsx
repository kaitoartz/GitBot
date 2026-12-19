"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { t, useLocale } from "../lib/locale";
import { useToast } from "./toast";
import { LogoMark } from "./logo";
import Link from "./page-link";
import { createBot } from "../lib/api";
import { setAvatarPref } from "../lib/avatar-prefs";
import {
  hasAnsweredCompanionSurvey,
  recordCompanionSurvey,
  type CompanionAnswer,
} from "../lib/companion-experiment";

const BotForm = dynamic(() => import("./bot-form"), { ssr: false });
const CreateBotWithAgentModal = dynamic(
  () => import("./share-modals").then((mod) => mod.CreateBotWithAgentModal),
  { ssr: false },
);
const ImportModal = dynamic(
  () => import("./share-modals").then((mod) => mod.ImportModal),
  { ssr: false },
);

const SLIDE_IMAGES = ["/onboarding/slide-1-ai-job.webp", "/onboarding/slide-2-one-code.webp", "/onboarding/slide-3-marketplace.webp", "/onboarding/slide-4-get-listed.webp"];
const SLIDE_KEYS = [
  ["onboarding.slideJobTitle", "onboarding.slideJobBody"],
  ["onboarding.slideShareTitle", "onboarding.slideShareBody"],
  ["onboarding.slideMarketplaceTitle", "onboarding.slideMarketplaceBody"],
  ["onboarding.slideListedTitle", "onboarding.slideListedBody"],
] as const;

// First-run flow: hero (mark, intro, explainer carousel, three actions)
// crossfading to the real bot studio. Creating or importing calls onDone
// (the host reloads bots and carries on); the flow itself never navigates.
export default function OnboardingFlow({ onDone, active = true }: { onDone: () => void; active?: boolean }) {
  const locale = useLocale();
  const [studio, setStudio] = useState(false);
  const [importing, setImporting] = useState(false);
  const [agentCreating, setAgentCreating] = useState(false);
  const [bootstrapping, setBootstrapping] = useState(false);
  const [slide, setSlide] = useState(0);
  const [companionAnswered, setCompanionAnswered] = useState(false);
  const [companionThanks, setCompanionThanks] = useState(false);
  const { toast, view: toastView } = useToast();
  const bodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setCompanionAnswered(hasAnsweredCompanionSurvey());
  }, []);

  function answerCompanion(answer: CompanionAnswer) {
    recordCompanionSurvey(answer);
    setCompanionAnswered(true);
    setCompanionThanks(true);
  }

  function goStudio() {
    bodyRef.current?.scrollTo({ top: 0 });
    setStudio(true);
  }

  function goHero() {
    bodyRef.current?.scrollTo({ top: 0 });
    setStudio(false);
  }

  return (
    <>
      <div className="ob-stack" ref={bodyRef}>
          <div className={studio ? "ob-pane ob-hero ob-hide" : "ob-pane ob-hero"}>
            <div className="ob-pane-inner">
          <main className="onboarding" aria-label={t(locale, "onboarding.welcomeAria")}>
            <LogoMark height={156} />
            <div className="onboarding-intro">
              <h1>{t(locale, "onboarding.welcome")}</h1>
              <p>{t(locale, "onboarding.tagline")}</p>
            </div>
            <div
              className="onboarding-panel"
              aria-roledescription="carousel"
              aria-label={t(locale, "onboarding.whatIs")}
            >
              <div
                className="onboarding-track"
                style={{ transform: `translateX(-${slide * 100}%)` }}
              >
                {SLIDE_KEYS.map(([titleKey, bodyKey], i) => (
                  <section
                    key={titleKey}
                    className="onboarding-slide"
                    aria-roledescription="slide"
                    aria-label={`${i + 1} ${t(locale, "onboarding.slideOne")} ${SLIDE_KEYS.length}`}
                    aria-hidden={i !== slide}
                  >
                    <div className="onboarding-ph" aria-hidden="true">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={SLIDE_IMAGES[i]} alt="" loading={i === 0 ? "eager" : "lazy"} />
                    </div>
                    <div>
                      <h2>{t(locale, titleKey)}</h2>
                      <p>{t(locale, bodyKey)}</p>
                    </div>
                  </section>
                ))}
              </div>
            </div>
            <div className="onboarding-dots" aria-label={t(locale, "onboarding.chooseSlide")}>
              {SLIDE_KEYS.map(([titleKey], i) => (
                <button
                  key={titleKey}
                  type="button"
                  className={i === slide ? "dot active" : "dot"}
                  aria-label={`${t(locale, "onboarding.goToSlide")} ${i + 1}: ${t(locale, titleKey)}`}
                  aria-current={i === slide || undefined}
                  onClick={() => setSlide(i)}
                />
              ))}
            </div>
            {!companionAnswered ? (
              <section
                aria-labelledby="companion-survey-question"
                style={{
                  display: "grid",
                  gap: 12,
                  marginBlock: 20,
                  padding: 16,
                  border: "1px solid var(--border)",
                  borderRadius: "var(--radius-md)",
                  background: "var(--surface)",
                }}
              >
                <p id="companion-survey-question">
                  {t(locale, "onboarding.surveyQuestion")}
                </p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {(["yes", "no", "maybe"] as const).map((answer) => (
                    <button
                      key={answer}
                      type="button"
                      className="btn-secondary"
                      onClick={() => answerCompanion(answer)}
                    >
                      {t(locale, `onboarding.${answer}` as "onboarding.yes" | "onboarding.no" | "onboarding.maybe")}
                    </button>
                  ))}
                </div>
              </section>
            ) : companionThanks ? (
              <p role="status">{t(locale, "onboarding.thanks")}</p>
            ) : null}
            <div className="onboarding-acts">
              <button
                type="button"
                className="btn-primary"
                onClick={goStudio}
              >
                {t(locale, "onboarding.createManually")}
              </button>
              <button type="button" className="btn-secondary" onClick={() => setAgentCreating(true)}>
                {t(locale, "onboarding.createWithAgent")}
              </button>
              <div className="onboarding-acts-row">
                <Link href="/marketplace" className="btn-secondary">{t(locale, "onboarding.startMarketplace")}</Link>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setImporting(true)}
                  disabled={bootstrapping}
                >
                  {t(locale, "onboarding.importBot")}
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={bootstrapping}
                  onClick={async () => {
                    setBootstrapping(true);
                    try {
                      const res = await fetch("/bootstrap", { method: "POST" });
                      const data = await res.json().catch(() => ({}));
                      if (!res.ok) throw new Error(data?.error || t(locale, "onboarding.bootstrapFailed"));
                      toast(t(locale, "onboarding.teamBootstrapped"));
                      onDone();
                    } catch (err: any) {
                      toast(err?.message ?? t(locale, "onboarding.bootstrapFailed"));
                    } finally {
                      setBootstrapping(false);
                    }
                  }}
                >
                  {bootstrapping ? (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                      <span
                        aria-hidden="true"
                        style={{
                          width: 14,
                          height: 14,
                          border: "2px solid currentColor",
                          borderTopColor: "transparent",
                          borderRadius: "50%",
                          display: "inline-block",
                          animation: "spin 0.8s linear infinite",
                        }}
                      />
                      {t(locale, "onboarding.bootstrapping")}
                    </span>
                  ) : (
                    t(locale, "onboarding.bootstrapTeam")
                  )}
                </button>
              </div>
            </div>
          </main>
            </div>
          </div>
          <div className={studio ? "ob-pane ob-studio" : "ob-pane ob-studio ob-hide"}>
            <div className="ob-pane-inner">
          <div className="form-pane">
            <BotForm
              active={active && studio && !importing && !agentCreating}
              bot={null}
              onClose={goHero}
              onSaved={(saved, pref) => {
                setAvatarPref(saved.id, pref);
                onDone();
              }}
              onDeleted={goHero}
              onShare={() => {}}
            />
          </div>
            </div>
          </div>
      </div>
      {toastView}
      {agentCreating && <CreateBotWithAgentModal onClose={() => setAgentCreating(false)} />}
      {importing && (
        <ImportModal
          onClose={() => setImporting(false)}
          onAdd={(parsed) => {
            setImporting(false);
            createBot({
              name: String(parsed.name),
              emoji: typeof parsed.emoji === "string" ? parsed.emoji : undefined,
              description: typeof parsed.description === "string" ? parsed.description : undefined,
              instructions: typeof parsed.instructions === "string" ? parsed.instructions : undefined,
              setupInstructions:
                typeof parsed.setupInstructions === "string" ? parsed.setupInstructions : undefined,
              model: typeof parsed.model === "string" ? parsed.model : undefined,
              permissionMode: typeof parsed.permissionMode === "string" ? parsed.permissionMode : undefined,
              allowedTools: Array.isArray(parsed.allowedTools)
                ? (parsed.allowedTools as string[])
                : undefined,
              disallowedTools: Array.isArray(parsed.disallowedTools)
                ? (parsed.disallowedTools as string[])
                : undefined,
              agent: typeof parsed.agent === "string" ? parsed.agent : undefined,
            }).then(
              ({ bot: added }) => {
                setAvatarPref(added.id, { mascot: "ghost", color: "var(--brand-sun)" });
                onDone();
              },
              (e) => toast(e instanceof Error ? e.message : String(e)),
            );
          }}
        />
      )}
    </>
  );
}
