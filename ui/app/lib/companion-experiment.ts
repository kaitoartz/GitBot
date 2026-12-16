export type CompanionAnswer = "yes" | "no" | "maybe";

export type CompanionExperiment = {
  clicks: number;
  answers: Record<CompanionAnswer, number>;
  answered: boolean;
  firstClickAt: number | null;
};

const KEY = "gitbot:companion-experiment";

const DEFAULTS: CompanionExperiment = {
  clicks: 0,
  answers: { yes: 0, no: 0, maybe: 0 },
  answered: false,
  firstClickAt: null,
};

function load(): CompanionExperiment {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULTS, answers: { ...DEFAULTS.answers } };
    const parsed = JSON.parse(raw) as Partial<CompanionExperiment>;
    return {
      clicks: typeof parsed.clicks === "number" ? parsed.clicks : 0,
      answers: {
        yes: typeof parsed.answers?.yes === "number" ? parsed.answers.yes : 0,
        no: typeof parsed.answers?.no === "number" ? parsed.answers.no : 0,
        maybe: typeof parsed.answers?.maybe === "number" ? parsed.answers.maybe : 0,
      },
      answered: typeof parsed.answered === "boolean" ? parsed.answered : false,
      firstClickAt: typeof parsed.firstClickAt === "number" ? parsed.firstClickAt : null,
    };
  } catch {
    return { ...DEFAULTS, answers: { ...DEFAULTS.answers } };
  }
}

function save(data: CompanionExperiment): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    // private mode or quota exceeded — ignore
  }
}

export function recordCompanionClick(): void {
  const data = load();
  data.clicks += 1;
  if (data.firstClickAt === null) data.firstClickAt = Date.now();
  save(data);
}

export function recordCompanionSurvey(answer: CompanionAnswer): void {
  if (answer !== "yes" && answer !== "no" && answer !== "maybe") return;
  const data = load();
  data.answers[answer] += 1;
  data.answered = true;
  save(data);
}

export function getCompanionExperiment(): CompanionExperiment {
  return load();
}

export function hasAnsweredCompanionSurvey(): boolean {
  return load().answered;
}