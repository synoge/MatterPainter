import { type PrinterProfile } from "./types";

export const bambuA1MiniProfile: PrinterProfile = {
  printerId: "bambu_a1_mini",
  displayName: "Bambu Lab A1 Mini",
  bedSize: { x: 180, y: 180, z: 180 },
  nozzleDiameter: 0.4,
  filamentSystem: {
    type: "AMS_LITE",
    maxSlots: 4,
    hasCutter: true,
    bowdenLengthMm: 420,
    purgeVolumeDefault: 140
  },
  defaultPrintSettings: {
    layerHeight: 0.2,
    wallLoops: 3,
    infillPercent: 15,
    infillPattern: "grid",
    topLayers: 4,
    bottomLayers: 4,
    supportEnabled: false
  }
};

export const anycubicKobra3ComboProfile: PrinterProfile = {
  printerId: "anycubic_kobra_3_combo",
  displayName: "Anycubic Kobra 3 Combo",
  bedSize: { x: 250, y: 250, z: 260 },
  nozzleDiameter: 0.4,
  filamentSystem: {
    type: "ACE_PRO",
    maxSlots: 4,
    hasCutter: true,
    bowdenLengthMm: 500,
    purgeVolumeDefault: 160
  },
  defaultPrintSettings: {
    layerHeight: 0.2,
    wallLoops: 3,
    infillPercent: 15,
    infillPattern: "gyroid",
    topLayers: 4,
    bottomLayers: 4,
    supportEnabled: false
  }
};

export const defaultPrinterProfiles = [
  bambuA1MiniProfile,
  anycubicKobra3ComboProfile
];

export function getPrinterProfileById(printerId: string): PrinterProfile {
  return (
    defaultPrinterProfiles.find((profile) => profile.printerId === printerId) ??
    bambuA1MiniProfile
  );
}
