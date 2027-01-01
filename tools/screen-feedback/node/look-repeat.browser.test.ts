await import("./fixtures/ordinary-browsers.ts");
for (const turn of [1, 2, 3, 4]) {
  await import(`./theme.browser.test.ts?turn=${turn}`);
}

export {};
