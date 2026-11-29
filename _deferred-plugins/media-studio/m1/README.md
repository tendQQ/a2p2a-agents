# M1 frame-based media exports

The existing eight media tools are unchanged. Four backend-only additions: media_layers_export, media_geometry_glb, media_midi_wav, media_beat_frame.

Projects are JSON: {fps:30,width:640,height:360,shots:[{startFrame:0,endFrame:300,layers:[{type:'bg',from:0,to:300,params:{color:'#123456'}}]}]}. Dimensions are even integers (16..4096); M1 is fixed at 30fps, at most 18000 frames. Shot intervals are global [startFrame,endFrame), ordered and nonoverlapping. Layer intervals are relative to each shot, [from,to); painter order is array order. Gaps render black in video. Local image paths resolve relative to project JSON and must stay in the call workspace.

Layer params:
- bg: color or gradient:[startColor,endColor].
- image: src (local), x,y,width,height optional, kenBurns:{scaleFrom:1,scaleTo:1.03}. Cover fit, centered crop.
- text: text, x,y,fontSize,color,fadeInFrames:15,risePixels:24. Uses a preloaded Chinese font. Worker defaults to Windows Microsoft YaHei; its programmatic job supports an explicit font path.
- three: minimal cube/sphere validation only; shape,color,x,y,width,height. Same Canvas pipeline, software ANGLE SwiftShader.

renderProject({workspace,project:'project.json',out:'movie.mp4',mode:'auto'}) starts an isolated worker. auto tries WebCodecs then RGBA. Explicit mode webcodecs/rgba fails without changing engines; mode png supports frame and transparent (skips background layers, retains image opacity). All outputs refuse overwrite. Cancel/timeout only terminate this worker tree. Temporary bundles/encoded IVF remain under workspace/.media-m1 for inspection; no frame PNG sequences are generated. Outputs, IVF and temp caches consume disk until the caller cleans its own workspace.

Remotion 4.0.539 remains the deterministic composition/frame scheduler. renderFrames(imageFormat:'none',concurrency:1) does not capture a browser image. Every frame waits on delayRender until draw, encoding/upload, and timing acknowledgement complete. A connection _rawSend guard counts all CDP sessions and rejects Page.captureScreenshot. M1 never calls renderMedia. No captureStream/MediaRecorder, wall-clock sampling or video-layer support.

Strict pixel preservation uses lossless VP9: pack R,G,B into three full-range grayscale luma planes in the page, VideoEncoder q=0, timestamps round(frame*1e6/30). Node receives compressed chunks, writes timestamped IVF, FFmpeg reconstructs RGB and encodes H.264 RGB lossless (libx264rgb CRF0) into fragmented MP4. This is not mere remux: the RGB unpack and H.264 encode cost is included in total/muxMs. Profile is High 4:4:4 Predictive; some consumer players do not support it. A separate lossy yuv420p compatibility export would not satisfy the pixel-equality contract. RGBA fallback feeds FFmpeg stdin with backpressure and uses the same lossless H.264 RGB output. Audio remains independent WAV.

perFrame reports elapsed completion-to-completion times from Remotion onFrameUpdate, including CDP seek/ready waits and the first frame startup. pagePerFrame counts draw + encode/upload inside the page. outputPerFrame counts extraction/packing + encode + HTTP acknowledgement; readPerFrame counts pixel read/packing. samples and schedulerSamples retain every measurement; P50/P95 use nearest-rank. totalMs includes bundle, browser, rendering and final encoding; it is measured after worker imports. Peak memory is benchmarked separately as process-tree RSS sampled every 50ms (not an allocator high-water mark).

GLB export uses Three.js GLTFExporter, a scoped Node FileReader shim for Blob, and GLTFLoader reload verification. Music supports local SMF format0 single-track PPQ MIDI, tempo events and note-on/off; demo is four 4/4 bars at 120 BPM. Synthesis is a CPU oscillator with attack/release envelope, mono 48kHz PCM16. It is a validation synth, not a General MIDI sound bank. Beat mapping is constant-tempo: round(((bar-1)*beatsPerBar+beat-1)*4/beatUnit*60/bpm*30), bar/beat one-based, output frame zero-based.

Install only the three dependency in this isolated m1 directory using npm ci; do not run npm install in the symlinked parent node_modules. React/Remotion/FFmpeg are read from the existing media-studio/root installation. No Blender, model weights or discrete GPU dependency.
