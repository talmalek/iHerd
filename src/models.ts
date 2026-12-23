import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

export interface LoadedModelAsset {
  scene: THREE.Object3D;
  animations: THREE.AnimationClip[];
}

export interface GameModels {
  dog: LoadedModelAsset | null;
  sheep: LoadedModelAsset | null;
  tree: LoadedModelAsset | null;
  windmill: LoadedModelAsset | null;
}

const loader = new GLTFLoader();

async function tryLoadGLB(url: string): Promise<LoadedModelAsset | null> {
  try {
    const gltf: GLTF = await loader.loadAsync(url);
    gltf.scene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });
    return { scene: gltf.scene, animations: gltf.animations };
  } catch {
    return null;
  }
}

export async function loadGameModels(): Promise<GameModels> {
  const [dog, sheep, tree, windmill] = await Promise.all([
    tryLoadGLB('./models/dog.glb'),
    tryLoadGLB('./models/sheep.glb'),
    tryLoadGLB('./models/tree.glb'),
    tryLoadGLB('./models/windmill.glb'),
  ]);
  return { dog, sheep, tree, windmill };
}

export function cloneAnimatedModel(
  asset: LoadedModelAsset,
  targetHeight: number,
): { root: THREE.Object3D; mixer: THREE.AnimationMixer | null; actions: Map<string, THREE.AnimationAction> } {
  const cloned = SkeletonUtils.clone(asset.scene);

  // Prevent Three.js SkinnedMesh frustum-culling disappearance
  cloned.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      child.frustumCulled = false;
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });

  cloned.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(cloned);
  const size = new THREE.Vector3();
  box.getSize(size);

  if (Number.isFinite(size.y) && size.y > 0.05) {
    const scale = THREE.MathUtils.clamp(targetHeight / size.y, 0.05, 5.0);
    cloned.scale.multiplyScalar(scale);
    cloned.updateMatrixWorld(true);
    const scaledBox = new THREE.Box3().setFromObject(cloned);
    if (Number.isFinite(scaledBox.min.y)) {
      cloned.position.y -= scaledBox.min.y;
    }
  } else {
    cloned.scale.setScalar(0.35);
  }

  const actions = new Map<string, THREE.AnimationAction>();
  let mixer: THREE.AnimationMixer | null = null;
  if (asset.animations.length > 0) {
    mixer = new THREE.AnimationMixer(cloned);
    for (const clip of asset.animations) {
      actions.set(clip.name.toLowerCase(), mixer.clipAction(clip));
    }
  }

  return { root: cloned, mixer, actions };
}
