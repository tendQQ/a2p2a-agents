/**
 * 中文文字卡：每页 text + 可选 subtitle，淡入 + 上移（rise），页尾淡出。
 * 与老的 ffmpeg drawtext 版同义（居中对齐、副标题小一号、0.4s 淡入淡出），但多了位移。
 *
 * 字体：渲染端把**字体文件本体**拷进 bundle 的 public 目录，这里用 FontFace API 加载
 * （Noto Serif SC 是可变字体，默认实例是 ExtraLight → weight 必须显式写 400，
 *  见 skill「中文文字动画渲染」）。加载期间用 delayRender 卡住，避免前几帧掉到兜底字体。
 */
import {useEffect, useRef, useState} from 'react';
import {AbsoluteFill, continueRender, delayRender, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';

const FALLBACK = '"Noto Serif SC", "Microsoft YaHei", sans-serif';

export const TextCard = ({
  slides = [],
  fontSize = 72,
  color = '#ffffff',
  defaultBackground = '#14213d',
  fontUrl = null,
  fontFamily = 'MediaStudioCJK',
  fadeSeconds = 0.4,
  rise = 24,
}) => {
  const handle = useRef(null);
  const [ready, setReady] = useState(!fontUrl);

  useEffect(() => {
    if (!fontUrl) return;
    handle.current = delayRender(`font-${fontUrl}`);
    const face = new FontFace(fontFamily, `url(${staticFile(fontUrl)})`, {weight: '400'});
    face.load()
      .then(loaded => { document.fonts.add(loaded); })
      .catch(() => { /* 加载不到就掉兜底字体，不假装成功：工具侧会把 font_url 一起报回去 */ })
      .then(() => { continueRender(handle.current); setReady(true); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fontUrl]);

  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  let acc = 0;
  const spans = slides.map(slide => {
    const frames = Math.max(1, Math.round((slide.seconds ?? 1) * fps));
    const span = {from: acc, to: acc + frames, ...slide};
    acc += frames;
    return span;
  });
  const current = spans.find(s => frame >= s.from && frame < s.to) || spans[spans.length - 1];
  if (!current) return <AbsoluteFill style={{backgroundColor: defaultBackground}} />;

  const local = frame - current.from;
  const length = current.to - current.from;
  const fadeFrames = Math.max(1, Math.round(fadeSeconds * fps));
  const fadeIn = Math.min(1, local / fadeFrames);
  const fadeOut = length > fadeFrames * 2 ? Math.min(1, (length - local) / fadeFrames) : 1;
  const opacity = Math.max(0, Math.min(fadeIn, fadeOut));
  const offset = rise * (1 - Math.min(1, local / fadeFrames));
  const background = current.background || defaultBackground;
  const family = fontUrl && ready ? `${fontFamily}, ${FALLBACK}` : FALLBACK;

  return (
    <AbsoluteFill style={{backgroundColor: background, alignItems: 'center', justifyContent: 'center'}}>
      <div style={{opacity, transform: `translateY(${offset}px)`, textAlign: 'center', padding: '0 6%'}}>
        <div style={{
          fontFamily: family, fontWeight: 400, fontSize,
          color, letterSpacing: 2, lineHeight: 1.35, wordBreak: 'break-word',
        }}>{current.text}</div>
        {current.subtitle ? (
          <div style={{
            fontFamily: family, fontWeight: 400, fontSize: Math.max(12, Math.round(fontSize * 0.45)),
            color: '#b4c8e6', marginTop: Math.round(fontSize * 0.5), letterSpacing: 1,
          }}>{current.subtitle}</div>
        ) : null}
      </div>
    </AbsoluteFill>
  );
};
