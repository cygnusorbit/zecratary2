#!/bin/bash
# Double-click to rebuild and restart the local production server (same steps as the project rules).
cd "$(dirname "$0")/.." || exit 1
lsof -ti :3000 | xargs kill -9 2>/dev/null
(cd apps/web && npx tsc --noEmit) || { echo "TypeScript check failed"; read -r -p "Press Enter to close"; exit 1; }
npm run build || { echo "Build failed"; read -r -p "Press Enter to close"; exit 1; }
node server.js
