// Presets de movimento (BUILD.md §9). Usados apenas nas Edge Functions.

// Modo single — movimento sobre uma foto:
export const MOVEMENT_PROMPTS: Record<string, string> = {
  dolly:
    'Slow cinematic dolly push-in, camera moves straight forward with gentle parallax. Smooth steady slow speed. ' +
    'Rigid static architecture, walls, paneling, shelves and furniture do not deform, straight lines stay perfectly straight, no warping. Photorealistic, warm lighting. No people, no morphing, no flicker.',
  travelling:
    'Slow lateral tracking shot, camera glides smoothly sideways with natural parallax. Steady cinematic speed. ' +
    'Rigid static interior, straight lines stay straight, furniture does not deform. Photorealistic. No people, no morphing, no warping.',
  drone:
    'Slow cinematic aerial drone shot, camera floats near the ceiling and slowly descends while gliding forward, revealing the depth of the space. Very slow, steady, fluid motion. ' +
    'Rigid static architecture, fixed geometry, straight lines stay straight, no warping. Photorealistic, stable. No people.',
};

// Modo iluminação — mesma cena, transição de luz (dia↔noite). Câmera lenta.
export const LIGHT_PROMPTS: Record<string, string> = {
  day_to_night:
    'Slow cinematic camera move, very gentle push-in with natural parallax. Lighting gradually transitions from bright daytime through warm golden hour to blue-hour dusk and then night: the sky darkens, sunlight fades, and warm interior lights and lamps turn on, windows glow warm. ' +
    'Rigid static architecture, walls, paneling, shelves and furniture do not move or deform, all straight lines stay perfectly straight, no warping, no bending. Photorealistic, smooth continuous light transition, stable. No people, no morphing, no flicker.',
  night_to_day:
    'Slow cinematic camera move, very gentle push-in with natural parallax. Lighting gradually transitions from night to dawn to bright daytime: interior lamps turn off, the sky brightens from dark blue to sunrise to full daylight, natural light fills the room. ' +
    'Rigid static architecture, walls, paneling, shelves and furniture do not move or deform, all straight lines stay perfectly straight, no warping, no bending. Photorealistic, smooth continuous light transition, stable. No people, no morphing, no flicker.',
};

// Modo tour — transição suave de um ângulo do ambiente ao próximo (start→end frame):
export const TOUR_PROMPT =
  'Smooth cinematic camera move continuously walking through the room, gliding from the first viewpoint to the next with natural parallax, as if touring the space. Very slow, steady, fluid motion at constant speed. ' +
  'Rigid static architecture, fixed geometry, walls, wood paneling, shelves and furniture do not move or deform, all straight lines stay perfectly straight, no warping, no bending. Photorealistic, warm interior lighting, stable smooth motion. No people, no morphing, no flicker.';

// Tour com iluminação noturna (mesmo percurso, atmosfera de noite).
export const TOUR_PROMPT_NIGHT =
  'Smooth cinematic camera move continuously walking through the room at night, gliding from the first viewpoint to the next with natural parallax, as if touring the space. Very slow, steady, fluid motion at constant speed. ' +
  'Night-time atmosphere: warm interior lamps and lights are on, cozy evening ambiance, dark sky outside the windows. ' +
  'Rigid static architecture, fixed geometry, walls, wood paneling, shelves and furniture do not move or deform, all straight lines stay perfectly straight, no warping, no bending. Photorealistic, stable smooth motion. No people, no morphing, no flicker.';
