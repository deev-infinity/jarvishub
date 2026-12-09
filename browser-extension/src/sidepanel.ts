import { mountCompanionPanel } from "./panelCommon";

const root = document.getElementById("panelRoot");
if (root) {
  void mountCompanionPanel(root, { isPopup: false });
}
