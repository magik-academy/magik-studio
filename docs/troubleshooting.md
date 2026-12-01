# Troubleshooting

Ported from kit v1.1 (Platform notes, Setup instructions, install tests of 11/29/2026). The help skill reads this first.

## Any OS
- **"Studio is inside a synced folder"**: move the folder to your home folder and say "set me up" again. Synced folders evict files and break long renders.
- **The page does not open**: say "open my studio". The address can change (4700, 4701...). Always use the link your agent gives you.
- **Transcription fails right after install**: PyAV 19 breaks faster-whisper 1.2.1. Setup pins `av==18.1.1`; if a different version got in, say "repair the speech engine".
- **Download stopped**: run setup again; downloads resume and verified files are kept.
- **Not enough space**: core needs about 2 GB plus room for projects. Each extra tool shows its size before it downloads.

## macOS
- **Captions do not appear in the video**: the FFmpeg build has no libass. Install `ffmpeg-full` with Homebrew and set it as the studio FFmpeg (kit v1.1 Step 2).
- **A password prompt appeared**: that is macOS asking to install Homebrew or an app. Type your Mac password there, never in the chat.
- **Intel Macs**: not qualified yet. Apple Silicon is the tested platform.

## Windows
- **winget not found**: install "App Installer" from the Microsoft Store, then say "set me up" again.
- **Tools installed but "not found"**: close and reopen the Claude or Codex app so it sees the new PATH.
- **Smart App Control blocked a Python file**: setup stops on purpose. Do not turn security off. Tell support the blocked file name (Windows Security > App & browser control > protection history).
- **Transcription crashes on start**: install the Microsoft Visual C++ Redistributable (x64); CTranslate2 needs it.
- **Windows on ARM (Snapdragon)**: the speech engine may need the x64 Python with the matching Visual C++ runtime. Not qualified yet.
- **Room-reverb removal**: its neural repair stack (DeepSpeed) is not qualified on Windows yet; the lesson falls back to the classic NARA-WPE pass.

## Still stuck
Say "I'm stuck" or press **I'm stuck** on the lesson page. Support: info@mindtech.one or the Whop community.
