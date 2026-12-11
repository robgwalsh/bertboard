import react from "@vitejs/plugin-react";
import { searchForWorkspaceRoot } from "vite";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  server: {
    fs: {
      // The Game Browser bundles the games in the repository's games/ folder.
      allow: [searchForWorkspaceRoot(process.cwd()), "../games"],
    },
  },
  test: {
    // Component tests opt into a DOM with a `@vitest-environment jsdom` comment.
    environment: "node",
  },
});
