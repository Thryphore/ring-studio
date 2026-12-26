import * as THREE from "three";

// A fine, continuous metal texture works on the shank, prongs, and galleries
// without UV seams. Pixel-footprint filtering keeps distant grain stable.
const frostNoise = /* glsl */ `
  varying vec3 vFrostPosition;
  float softFrostHash(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  float softFrostNoise(vec3 p) {
    vec3 cell = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(softFrostHash(cell), softFrostHash(cell + vec3(1,0,0)), f.x),
          mix(softFrostHash(cell + vec3(0,1,0)), softFrostHash(cell + vec3(1,1,0)), f.x), f.y),
      mix(mix(softFrostHash(cell + vec3(0,0,1)), softFrostHash(cell + vec3(1,0,1)), f.x),
          mix(softFrostHash(cell + vec3(0,1,1)), softFrostHash(cell + vec3(1,1,1)), f.x), f.y), f.z);
  }
`;

// The environment map contains the studio, but not the jewelry itself.
// Approximate each head's solid angle on the shank with a soft sphere.
// Using view space keeps the reflected shadows attached during orbiting.
function addSettingReflections(shader, settings) {
  shader.uniforms.uSettings = {
    value: settings.map(
      ({ position, halfWidth, halfLength, depth }) =>
        new THREE.Vector4(
          position.x,
          position.y - depth * 0.22,
          position.z,
          Math.sqrt(halfWidth * halfLength) * 0.76,
        ),
    ),
  };
  const varying = `varying vec4 vSetting[${settings.length}];`;
  shader.vertexShader = shader.vertexShader
    .replace(
      "#include <common>",
      `#include <common>
      uniform vec4 uSettings[${settings.length}];
      ${varying}`,
    )
    .replace(
      "#include <begin_vertex>",
      /* glsl */ `
      #include <begin_vertex>
      for (int i = 0; i < ${settings.length}; i++) {
        vSetting[i] = vec4((modelViewMatrix * vec4(uSettings[i].xyz, 1.0)).xyz, uSettings[i].w);
      }
    `,
    );
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", `#include <common>\n${varying}`)
    .replace(
      "#include <lights_fragment_maps>",
      /* glsl */ `
      #include <lights_fragment_maps>
      vec3 reflectedRay = reflect(-geometryViewDir, geometryNormal);
      float blocked = 0.0;
      for (int i = 0; i < ${settings.length}; i++) {
        vec3 toHead = vSetting[i].xyz + vViewPosition;
        float radius = vSetting[i].w;
        float along = max(dot(toHead, reflectedRay), 0.0);
        float miss = length(toHead - along * reflectedRay) / radius;
        float coverage = smoothstep(0.0, radius, along) * (1.0 - smoothstep(0.62, 1.18, miss));
        float facing = max(0.0, dot(geometryNormal, normalize(toHead)));
        float proximity = min(1.0, radius * radius / dot(toHead, toHead));
        blocked = max(blocked, 0.70 * coverage + 0.22 * facing * proximity);
      }
      radiance *= 1.0 - blocked;
    `,
    );
}

export function createMetalMaterial(color, finish, settings = []) {
  const yellow = /Yellow/.test(finish);
  const rose = /Rose/.test(finish);
  const platinum = finish === "Platinum";
  // Calibrate reflected alloy colors in linear space so every precious metal
  // reads authentically under the 1.90 studio exposure without washing out.
  const alloyReflectance = {
    "14k Yellow": [1.0, 0.63, 0.24],
    "18k Yellow": [1.0, 0.56, 0.17],
    "14k Rose": [1.0, 0.54, 0.39],
    "18k Rose": [1.0, 0.6, 0.45],
    "14k White": [0.9, 0.89, 0.86],
    "18k White": [0.88, 0.88, 0.87],
    Platinum: [0.8, 0.82, 0.85],
  }[finish];
  const material = new THREE.MeshPhysicalMaterial({
    color: alloyReflectance
      ? new THREE.Color().setRGB(...alloyReflectance)
      : color,
    metalness: 1,
    roughness: yellow ? 0.068 : platinum ? 0.075 : rose ? 0.078 : 0.088,
    envMapIntensity: yellow ? 1.1 : rose ? 1.18 : platinum ? 1.15 : 1.12,
    clearcoat: 0,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec3 vFrostPosition;",
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvFrostPosition = (modelMatrix * vec4(position, 1.0)).xyz;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${frostNoise}`)
      .replace(
        "#include <roughnessmap_fragment>",
        /* glsl */ `
        #include <roughnessmap_fragment>
        vec3 frostCoordinate = vFrostPosition * 240.0;
        float frostFootprint = max(length(dFdx(frostCoordinate)), length(dFdy(frostCoordinate)));
        float frostVisibility = 1.0 - smoothstep(0.55, 1.5, frostFootprint);
        float frostGrain = mix(0.5, softFrostNoise(frostCoordinate), frostVisibility);
        roughnessFactor *= mix(0.90, 1.10, frostGrain);
      `,
      )
      .replace(
        "#include <normal_fragment_maps>",
        /* glsl */ `
        #include <normal_fragment_maps>
        float frostHeight = (frostGrain - 0.5) * 0.00004;
        vec3 frostDx = dFdx(-vViewPosition);
        vec3 frostDy = dFdy(-vViewPosition);
        vec3 frostR1 = cross(frostDy, normal);
        vec3 frostR2 = cross(normal, frostDx);
        float frostDet = dot(frostDx, frostR1) * faceDirection;
        if (abs(frostDet) > 1e-12) {
          vec3 frostGradient = sign(frostDet) * (dFdx(frostHeight) * frostR1 + dFdy(frostHeight) * frostR2);
          normal = normalize(abs(frostDet) * normal - frostGradient);
        }
      `,
      );
    if (settings.length) addSettingReflections(shader, settings);
  };
  material.customProgramCacheKey = () =>
    `studio-soft-frost-v3-${settings.length}`;
  return material;
}
