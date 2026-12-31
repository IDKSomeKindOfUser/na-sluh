import { defineConfig } from "@playwright/test";

const baseURL = "http://localhost:3100";

export default defineConfig({
  testDir: "e2e",
  retries: 0,
  use: { baseURL, browserName: "chromium", locale: "ru-RU", trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
    {
      name: "phone",
      use: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true },
    },
  ],
  webServer: {
    command:
      "npm run db:import && npx tsx e2e/seed-episodes.ts && npm run build && npm run start -- -p 3100",
    url: baseURL,
    env: { DATABASE_URL: ".data/e2e" },
    reuseExistingServer: false,
    timeout: 240000,
  },
});
