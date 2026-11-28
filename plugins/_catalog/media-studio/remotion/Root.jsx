/**
 * media-studio 的内置 composition。
 * 规格（宽/高/fps/总时长）由 inputProps 现算 —— 渲染端因此能任意指定分辨率/帧率/时长，
 * 而不是被写死在某一个 composition 里（calculateMetadata 是 Remotion 4 的官方口子）。
 */
import {Composition} from 'remotion';
import {TextCard} from './TextCard.jsx';

const meta = ({props}) => ({
  durationInFrames: Math.max(1, Math.round((props.durationSeconds ?? 3) * (props.fps ?? 30))),
  fps: props.fps ?? 30,
  width: props.width ?? 1080,
  height: props.height ?? 1920,
});

const cardDefaults = {
  slides: [], fontSize: 72, color: '#ffffff', defaultBackground: '#14213d',
  fontUrl: null, fontFamily: 'MediaStudioCJK', fadeSeconds: 0.4, rise: 24,
  durationSeconds: 3, fps: 30, width: 1080, height: 1920,
};


export const MediaStudioRoot = () => (
  <>
    <Composition
      id="TextCard"
      component={TextCard}
      durationInFrames={90}
      fps={30}
      width={1080}
      height={1920}
      defaultProps={cardDefaults}
      calculateMetadata={meta}
    />
  </>
);
