#!/bin/bash
# Wrapper: run a command inside the game-v2 monorepo (the sandbox shell resets cwd).
cd /home/z/my-project/game-v2 || exit 1
exec "$@"
