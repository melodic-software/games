import type { Journey } from "#node/journey.ts";

export const presenceJourney: Journey = {
  name: "the person sees whether an agent listens",
  async go({ person, run }) {
    await person.sees("No agent yet");
    const first = run(["listen"]);
    await person.sees("Agent listens");
    const second = run(["listen", "--for", "1"]);
    if (!(await first).answer.replaced) {
      throw new Error("The first one still listens.");
    }
    await second;
    await person.sees("Agent last heard");
  },
};
