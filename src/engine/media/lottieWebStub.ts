// jsdom has no 2D canvas and every lottie-web build draws one on import, so DOM tests resolve 'lottie-web' here
// (see vitest.config.ts). LottieAsset skips playback when `loadAnimation` is missing, as it does under SSR.
const lottieWebStub = {};
export default lottieWebStub;
