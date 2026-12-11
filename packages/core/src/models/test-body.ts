import { buildBiped } from './biped.ts';
import type { BodyBones } from './biped.ts';
import type { Stance } from './body-frame.ts';
import { MeshBuilder } from './mesh.ts';
import type { MeshData } from './mesh.ts';
import type { SpeciesParams } from './species.ts';

export interface BuiltBody {
  readonly mesh: MeshData;
  readonly body: BodyBones;
}

export function builtBody(species: SpeciesParams, stance: Stance): BuiltBody {
  const builder = new MeshBuilder();
  const body = buildBiped(builder, species, stance);
  return { mesh: builder.build(), body };
}
