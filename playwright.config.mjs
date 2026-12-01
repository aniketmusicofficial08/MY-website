import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/browser", timeout: 45000, fullyParallel: false, workers: 1,
  outputDir: "tests/browser-results",
  reporter: [["list"], ["json", { outputFile: "docs/evidence/security-release-20260905/browser-results.json" }]],
  use: { baseURL: "https://127.0.0.1:4187", ignoreHTTPSErrors: true, screenshot: "only-on-failure", trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { browserName: "chromium" } },
    { name: "firefox", use: { browserName: "firefox" } }, { name: "webkit", use: { browserName: "webkit" } }],
  webServer: { command: "python tests/serve_with_headers.py 4187 --https", url: "https://127.0.0.1:4187", ignoreHTTPSErrors: true, reuseExistingServer: false },
});

