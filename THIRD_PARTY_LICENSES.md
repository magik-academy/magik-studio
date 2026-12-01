# Third-party components

Nothing below is bundled in this repository: each item is downloaded from its publisher at install time, at a pinned revision.

## Models

| Component | Source | License | Note |
|---|---|---|---|
| depth-anything/Depth-Anything-V2-Small-hf | huggingface.co/depth-anything/Depth-Anything-V2-Small-hf @ 5426e4f0 | apache-2.0 | |
| hexgrad/Kokoro-82M | huggingface.co/hexgrad/Kokoro-82M @ f3ff3571 | apache-2.0 | |
| ResembleAI/resemble-enhance | huggingface.co/ResembleAI/resemble-enhance @ 4e3510ce | mit | |
| dropbox-dash/faster-whisper-large-v3-turbo | huggingface.co/dropbox-dash/faster-whisper-large-v3-turbo @ 0a363e91 | mit | |
| Helsinki-NLP/opus-mt-ROMANCE-en | huggingface.co/Helsinki-NLP/opus-mt-ROMANCE-en @ e9ca9975 | apache-2.0 | |
| Helsinki-NLP/opus-mt-en-ROMANCE | huggingface.co/Helsinki-NLP/opus-mt-en-ROMANCE @ f8f3a28e | apache-2.0 | |
| facebook/sam2.1-hiera-tiny | huggingface.co/facebook/sam2.1-hiera-tiny @ de431c40 | apache-2.0 | |
| segmind/tiny-sd | huggingface.co/segmind/tiny-sd @ cad0bd74 | creativeml-openrail-m | |
| adefossez/HTDemucs | huggingface.co/adefossez/HTDemucs @ cbc8a9b1 | UNCONFIRMED | |
| myshell-ai/OpenVoiceV2 | huggingface.co/myshell-ai/OpenVoiceV2 @ f36e7edf | mit | |
| MediaPipe Face Landmarker | https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task | check publisher | |
| MediaPipe Hand Landmarker | https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task | check publisher | |
| Real-ESRGAN x4plus | https://github.com/xinntao/Real-ESRGAN/releases/download/v0.1.0/RealESRGAN_x4plus.pth | check publisher | |
| YuNet | https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet | check publisher | |
| Light-ASD TalkSet | https://github.com/Junhua-Liao/Light-ASD/tree/ed38c232de5efe0261dbd68627c0ade7cdfe14eb/weight | check publisher | |

Flags carried from kit v1.1: HTDemucs weight terms unconfirmed; Tiny-SD is CreativeML OpenRAIL-M (use restrictions); SyncNet V2 weights are research-use (excluded); pyannote gated (not used).

## Tools

- FFmpeg (LGPL/GPL depending on build; installed from Homebrew/winget, not bundled)
- Node.js (MIT)
- uv (Apache-2.0/MIT)
- faster-whisper (MIT), CTranslate2 (MIT), PyAV (BSD)
- HyperFrames by HeyGen (check license; installed with npx)
- Blender (GPL; installed by the user's package manager on demand)
- MediaPipe (Apache-2.0)
- OpenCV (Apache-2.0)
- PyTorch (BSD)
