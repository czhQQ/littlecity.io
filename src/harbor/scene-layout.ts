// World coordinates and the orthographic camera shared by the bake and interactive chart.
import { frameOf, project } from '@/render/camera';
import type { Vec3 } from '@/core/mat4';

export const artWidth = 1080;
export const artHeight = 1660;
export const plateWidth = 2160; // The extra coastline is visible on landscape screens and while panning.
export const harborCamera = { yaw: 12, pitch: 46, zoom: 1.32, target: [23.9, 1.1, 26.2] as Vec3 };
const camera = frameOf(harborCamera, artWidth, artHeight);
export const chartPoint = (x: number, z: number, y = 0.81): [number, number] => project(camera, [x, y, z], artWidth, artHeight);
export const shipAt = [26.3, 37.2] as const;
export const bridgeLine = [[15.6, 21.5], [23.5, 21.5], [23.5, 17.5], [26,17.5]] as const;
export const oldLine = [[15.6, 21.5],[18.5,21.5],[18.5,13.5],[23.5,13.5],[23.5,17.5],[26,17.5]] as const;
export const loadingLine = [[26,18.5],[26,25.5],[22.5,25.5],[22.5,31.5],[25,31.5],[25,34.5]] as const;
