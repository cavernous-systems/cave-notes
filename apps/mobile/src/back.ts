// The phone's Back button (or gesture): it closes what is open on top first, then steps back through the pages, and only then
// leaves the app. True when it did something; false when there is nothing left to go back from.
import type { Controller } from '../../desktop/src/renderer/controller';
import { narrow } from '../../desktop/src/renderer/layout';

export function goBack(ctl: Controller): boolean {
  const picker = document.querySelector<HTMLElement>('.cave-picker #cp-cancel');
  if (picker) {
    picker.click();
    return true;
  }
  // an open menu closes on Escape, wherever it hangs
  if (document.querySelector('.popover')) {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return true;
  }
  if (ctl.dialog.value) {
    ctl.closeDialog();
    return true;
  }
  if (ctl.tabSwitcherOpen.value) {
    ctl.tabSwitcherOpen.value = false;
    return true;
  }
  if (narrow.value && ctl.settings.value.showLeft && ctl.current.value) {
    ctl.toggleLeft();
    return true;
  }
  // the page list fills the screen while no page is open: from its search, back to the list
  if (narrow.value && !ctl.current.value && ctl.searchOpen.value) {
    ctl.showFiles();
    return true;
  }
  if (ctl.canGoBack.value) {
    void ctl.stepHistory(-1);
    return true;
  }
  return false;
}
