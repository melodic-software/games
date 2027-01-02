import { dirname } from "node:path";

const { INIT_CWD: folderBeforeNpm, npm_package_json: packageOfScript = "" } = process.env;
const isStartedByNpm = dirname(packageOfScript) === process.cwd();

export const callerFolder = (isStartedByNpm ? folderBeforeNpm : undefined) ?? process.cwd();
