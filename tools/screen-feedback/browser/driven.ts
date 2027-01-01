import { drivenWays } from "./driven-ways.ts";
import { openFeedback } from "./open-feedback.ts";
import { slicesWithAgent } from "./slices.ts";

openFeedback({ ...drivenWays, slices: slicesWithAgent });

const planted = (): void => void setTimeout(planted, 300);
planted();
