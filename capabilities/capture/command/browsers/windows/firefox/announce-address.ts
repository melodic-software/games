#!/usr/bin/env node
import net from "node:net";
import { env, exit } from "node:process";

const port = Number(env["FIREFOX_PORT"]);
const end = (): never => exit(0);

console.error(`WebDriver BiDi listening on ws://127.0.0.1:${port}`);
net.connect(port, "127.0.0.1").on("error", end).on("close", end);
