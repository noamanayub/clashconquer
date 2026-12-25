# Sound in the opening story

Everything in `apps/client/public/audio/story` was made for this game. Nothing was downloaded.

| What | Made with |
|---|---|
| Voices | Windows' built-in voices (George, Mark, David, Zira), changed and mixed afterwards: `docs/tools/speak_story_lines.ps1`, then `docs/tools/render_story_audio.py` |
| Effects, music, background | Calculated in `docs/tools/render_story_audio.py` |

Before selling or publicly releasing the game, check Microsoft's terms for shipping recordings of the Windows voices, or replace the `voice-*.mp3` files with recordings of real people.

To change a line: edit it in `speak_story_lines.ps1` and in `apps/client/src/game/intro/voices.ts`, then run both scripts.
