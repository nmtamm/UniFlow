import elephantImg from './elephant.png';
import elephantVideo from './elephant.mp4';
import giraffeImg from './giraffe.png';
import giraffeVideo from './giraffe.mp4';
import lionImg from './lion.png';
import lionVideo from './lion.mp4';
import monkeyImg from './monkey.png';
import monkeyVideo from './monkey.mp4';
import turtleImg from './turtle.png';
import turtleVideo from './turtle.mp4';
import uniflowLogoImg from './uniflow-logo.png';

export const UNIFLOW_LOGO_SRC = uniflowLogoImg;

export type MascotId = 'elephant' | 'giraffe' | 'lion' | 'monkey' | 'turtle';

export interface MascotInfo {
  id: MascotId;
  name: string;
  role: string;
  accent: string;
  tintBg: string;
  image: string;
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
