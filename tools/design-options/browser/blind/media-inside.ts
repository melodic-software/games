import type { Plan, PlannedShow } from "../../core/plan.ts";

async function inside(show: PlannedShow): Promise<PlannedShow> {
  if (show.kind === "picture") {
    return show;
  }
  const response = await fetch(show.address);
  return response.ok ? { ...show, address: URL.createObjectURL(await response.blob()) } : show;
}

/** An anonymous file comes only whole, and a browser cannot jump in that. Loaded before, it can. */
export async function withMediaInside(plan: Plan): Promise<Plan> {
  const questions = plan.questions.map(async (question) => {
    const options = question.options.map(async (option) => ({
      ...option,
      shows: await Promise.all(option.shows.map(inside)),
    }));
    return { ...question, options: await Promise.all(options) };
  });
  return { ...plan, questions: await Promise.all(questions) };
}
