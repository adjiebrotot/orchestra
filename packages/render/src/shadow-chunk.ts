import { ShaderChunk } from 'three';

/**
 * The number of samples of the soft shadow edge (design 4.5). three.js r186 takes 5 samples of a
 * Vogel disk, turned for each pixel by a noise. The noise shows as a dither on the lit faces of
 * close shots. 12 samples with no turn give a smooth edge.
 */
export const SHADOW_SAMPLES = 12;

/** The sampling of three.js r186 that the patch replaces. */
const NOISE_SAMPLING =
  /float phi = interleavedGradientNoise\( gl_FragCoord\.xy \) \* PI2;\s*shadow = \(\s*(?:texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample\( \d, 5, phi \) \* radius, shadowCoord\.z \) \)\s*\+?\s*){5}\) \* 0\.2;/;

function smoothSampling(samples: number): string {
  return `shadow = 0.0;
				for ( int i = 0; i < ${samples}; i ++ ) {
					shadow += texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( i, ${samples}, 0.0 ) * radius, shadowCoord.z ) );
				}
				shadow /= ${samples}.0;`;
}

const SMOOTH_SAMPLING = smoothSampling(SHADOW_SAMPLES);

/**
 * Replaces the noisy `PCFShadowMap` sampling with {@link SHADOW_SAMPLES} fixed Vogel disk samples
 * once, before the first material compiles (design 4.5, SC5).
 */
export function smoothShadowEdges(): void {
  const chunk = ShaderChunk.shadowmap_pars_fragment;
  if (chunk.includes(SMOOTH_SAMPLING)) {
    return;
  }
  if (!NOISE_SAMPLING.test(chunk)) {
    throw new Error('The shadow chunk of three.js changed. Update smoothShadowEdges().');
  }
  ShaderChunk.shadowmap_pars_fragment = chunk.replace(NOISE_SAMPLING, SMOOTH_SAMPLING);
}

/**
 * Gives the patched shadow chunk of {@link smoothShadowEdges} with `samples` Vogel disk samples,
 * for materials with a wider blur such as the baked stage (`scene/stage.ts`).
 */
export function shadowChunkWithSamples(samples: number): string {
  smoothShadowEdges();
  return ShaderChunk.shadowmap_pars_fragment.replace(SMOOTH_SAMPLING, smoothSampling(samples));
}
