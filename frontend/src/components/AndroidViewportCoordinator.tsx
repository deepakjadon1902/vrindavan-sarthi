import { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';

const FORM_CONTROL_SELECTOR = 'input, select, textarea, [contenteditable="true"]';

/**
 * Keeps the Android WebView's visual viewport state available to presentation
 * CSS. Native SystemBars owns system-bar insets; this component only exposes
 * viewport/IME state and never changes navigation, form or business behavior.
 */
const AndroidViewportCoordinator = () => {
  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android') return undefined;

    const root = document.documentElement;
    root.dataset.vrsPlatform = 'android';
    let frame: number | null = null;
    let baselineHeight = Math.max(window.innerHeight, window.visualViewport?.height || 0);

    const isFormControlFocused = () => {
      const active = document.activeElement;
      return active instanceof HTMLElement && active.matches(FORM_CONTROL_SELECTOR);
    };

    const updateViewportState = () => {
      frame = null;
      const viewport = window.visualViewport;
      const height = Math.round(viewport?.height || window.innerHeight);
      const width = Math.round(viewport?.width || window.innerWidth);

      if (!isFormControlFocused() && height > baselineHeight - 40) {
        baselineHeight = height;
      }

      root.style.setProperty('--vrs-visual-viewport-height', `${height}px`);
      root.style.setProperty('--vrs-visual-viewport-width', `${width}px`);
      root.dataset.vrsKeyboard = isFormControlFocused() && height < baselineHeight - 120 ? 'open' : 'closed';
    };

    const scheduleViewportState = () => {
      if (frame !== null) return;
      frame = window.requestAnimationFrame(updateViewportState);
    };

    window.addEventListener('resize', scheduleViewportState, { passive: true });
    window.addEventListener('orientationchange', scheduleViewportState, { passive: true });
    window.addEventListener('focusin', scheduleViewportState);
    window.addEventListener('focusout', scheduleViewportState);
    window.visualViewport?.addEventListener('resize', scheduleViewportState, { passive: true });
    window.visualViewport?.addEventListener('scroll', scheduleViewportState, { passive: true });
    updateViewportState();

    return () => {
      if (frame !== null) window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', scheduleViewportState);
      window.removeEventListener('orientationchange', scheduleViewportState);
      window.removeEventListener('focusin', scheduleViewportState);
      window.removeEventListener('focusout', scheduleViewportState);
      window.visualViewport?.removeEventListener('resize', scheduleViewportState);
      window.visualViewport?.removeEventListener('scroll', scheduleViewportState);
      delete root.dataset.vrsPlatform;
      delete root.dataset.vrsKeyboard;
      root.style.removeProperty('--vrs-visual-viewport-height');
      root.style.removeProperty('--vrs-visual-viewport-width');
    };
  }, []);

  return null;
};

export default AndroidViewportCoordinator;
