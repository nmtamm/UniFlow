import elephantCutoutImg from './elephant-cutout.png';
import elephantIdleImg from './elephant-idle.png';
import elephantImg from './elephant.png';
import elephantLoadingVideo from './elephant-loading.mp4';
import elephantVideo from './elephant.mp4';
import giraffeCutoutImg from './giraffe-cutout.png';
import giraffeIdleImg from './giraffe-idle.png';
import giraffeImg from './giraffe.png';
import giraffeLoadingVideo from './giraffe-loading.mp4';
import giraffeVideo from './giraffe.mp4';
import lionCutoutImg from './lion-cutout.png';
import lionIdleImg from './lion-idle.png';
import lionImg from './lion.png';
import lionLoadingVideo from './lion-loading.mp4';
import lionVideo from './lion.mp4';
import monkeyCutoutImg from './monkey-cutout.png';
import monkeyIdleImg from './monkey-idle.png';
import monkeyImg from './monkey.png';
import monkeyLoadingVideo from './monkey-loading.mp4';
import monkeyVideo from './monkey.mp4';
import turtleCutoutImg from './turtle-cutout.png';
import turtleIdleImg from './turtle-idle.png';
import turtleImg from './turtle.png';
import turtleLoadingVideo from './turtle-loading.mp4';
import turtleVideo from './turtle.mp4';
import uniflowLogoImg from './uniflow-logo.png';

export const UNIFLOW_LOGO_SRC = uniflowLogoImg;
export const ELEPHANT_LOADING_VIDEO_SRC = elephantLoadingVideo;

export type MascotId = 'elephant' | 'giraffe' | 'lion' | 'monkey' | 'turtle';
export type MascotName = 'elli' | 'gigi' | 'leo' | 'momo' | 'tori';
export type MascotKey = MascotId | MascotName;

export interface LoadingMascotClip {
  mascot: MascotName;
  video: string;
}

/** LoadingState picks one clip at random per mount. */
export const LOADING_MASCOT_CLIPS: readonly LoadingMascotClip[] = [
  { mascot: 'elli', video: elephantLoadingVideo },
  { mascot: 'gigi', video: giraffeLoadingVideo },
  { mascot: 'leo', video: lionLoadingVideo },
  { mascot: 'momo', video: monkeyLoadingVideo },
  { mascot: 'tori', video: turtleLoadingVideo },
] as const;

export interface MascotInfo {
  id: MascotId;
  name: string;
  role: string;
  accent: string;
  tintBg: string;
  image: string;
  cutout: string;
  idle: string;
  video: string;
  alt: string;
  isPrimary?: boolean;
}

export const MASCOTS: readonly MascotInfo[] = [
  {
    id: 'elephant',
    name: 'Elli',
    role: 'Workspace Lead',
    accent: '#4361ee',
    tintBg: '#e8eefc',
    image: elephantImg,
    cutout: elephantCutoutImg,
    idle: elephantIdleImg,
    video: elephantVideo,
    alt: 'UniFlow 3D clay elephant mascot',
    isPrimary: true,
  },
  {
    id: 'giraffe',
    name: 'Gigi',
    role: 'Calendar & Vision',
    accent: '#f59e0b',
    tintBg: '#fef6e4',
    image: giraffeImg,
    cutout: giraffeCutoutImg,
    idle: giraffeIdleImg,
    video: giraffeVideo,
    alt: 'UniFlow 3D clay giraffe mascot',
  },
  {
    id: 'lion',
    name: 'Leo',
    role: 'Sprint Manager',
    accent: '#f43f5e',
    tintBg: '#ffeef2',
    image: lionImg,
    cutout: lionCutoutImg,
    idle: lionIdleImg,
    video: lionVideo,
    alt: 'UniFlow 3D clay lion cub mascot',
  },
  {
    id: 'monkey',
    name: 'Momo',
    role: 'Chat Sync',
    accent: '#7c3aed',
    tintBg: '#f3ecff',
    image: monkeyImg,
    cutout: monkeyCutoutImg,
    idle: monkeyIdleImg,
    video: monkeyVideo,
    alt: 'UniFlow 3D clay monkey mascot',
  },
  {
    id: 'turtle',
    name: 'Tori',
    role: 'Check-in & Pace',
    accent: '#10b981',
    tintBg: '#e8fbf3',
    image: turtleImg,
    cutout: turtleCutoutImg,
    idle: turtleIdleImg,
    video: turtleVideo,
    alt: 'UniFlow 3D clay turtle mascot',
  },
] as const;

export const MASCOT_BY_ID: Record<MascotId, MascotInfo> = {
  elephant: MASCOTS[0],
  giraffe: MASCOTS[1],
  lion: MASCOTS[2],
  monkey: MASCOTS[3],
  turtle: MASCOTS[4],
};

export const MASCOT_BY_NAME: Record<MascotName, MascotInfo> = {
  elli: MASCOTS[0],
  gigi: MASCOTS[1],
  leo: MASCOTS[2],
  momo: MASCOTS[3],
  tori: MASCOTS[4],
};

export function resolveMascot(key: MascotKey): MascotInfo {
  if (key in MASCOT_BY_NAME) {
    return MASCOT_BY_NAME[key as MascotName];
  }
  return MASCOT_BY_ID[key as MascotId];
}
