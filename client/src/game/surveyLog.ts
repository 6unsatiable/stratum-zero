/** Which survey-log pages this browser has found. Kept apart from the journal screens, which load on demand. */
const SURVEY_KEY = "sz_survey_pages";
export function surveyFound(): string[] {
  try { const v = JSON.parse(localStorage.getItem(SURVEY_KEY) ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; }
}
export function addSurveyPage(id: string): void {
  const have = surveyFound();
  if (have.includes(id)) return;
  try { localStorage.setItem(SURVEY_KEY, JSON.stringify([...have, id])); } catch { /* private mode: the page is still shown once */ }
}
