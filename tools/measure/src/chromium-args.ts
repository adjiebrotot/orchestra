const AUTOPLAY = '--autoplay-policy=no-user-gesture-required';

/**
 * On macOS, ANGLE on Metal gives the GPU of the Mac. The Linux runners of CI have no GPU, so ANGLE
 * on SwiftShader gives a software WebGL2 there (design 9.2, 9.3).
 */
export function chromiumArgs(platform: NodeJS.Platform): string[] {
  if (platform === 'darwin') {
    return [AUTOPLAY, '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'];
  }
  return [AUTOPLAY, '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
}
