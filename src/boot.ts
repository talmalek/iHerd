import { attachMagneticButton } from './ui-effects';

const splashScreen = document.getElementById('splash-screen') as HTMLElement;
const btnStartPlaying = document.getElementById('btn-start-playing') as HTMLButtonElement;

attachMagneticButton(btnStartPlaying, { strength: 0.25, maxOffset: 12 });

let gameModulePromise: Promise<typeof import('./main')> | null = null;

btnStartPlaying.addEventListener('click', async () => {
  btnStartPlaying.disabled = true;
  if (!gameModulePromise) {
    gameModulePromise = import('./main');
  }
  const { openMainMenu } = await gameModulePromise;
  splashScreen.classList.add('is-hiding');
  window.setTimeout(() => {
    splashScreen.hidden = true;
    btnStartPlaying.disabled = false;
  }, 350);
  openMainMenu();
});
