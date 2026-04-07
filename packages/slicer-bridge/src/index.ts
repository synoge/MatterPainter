export type SlicerId =
  | "bambu-studio"
  | "orca-slicer"
  | "anycubic-slicer-next";

export interface InstalledSlicer {
  id: SlicerId;
  displayName: string;
  vendor: "Bambu" | "Orca" | "Anycubic";
  supportsDirectSend: boolean;
}

export interface SlicerLaunchRequest {
  slicerId: SlicerId;
  fileName: string;
  printerId: string;
}

export interface SlicerLaunchResult {
  accepted: boolean;
  summary: string;
}

const installedSlicers: InstalledSlicer[] = [
  {
    id: "bambu-studio",
    displayName: "Bambu Studio",
    vendor: "Bambu",
    supportsDirectSend: true
  },
  {
    id: "orca-slicer",
    displayName: "OrcaSlicer",
    vendor: "Orca",
    supportsDirectSend: true
  },
  {
    id: "anycubic-slicer-next",
    displayName: "Anycubic Slicer Next",
    vendor: "Anycubic",
    supportsDirectSend: true
  }
];

export function detectInstalledSlicers(): InstalledSlicer[] {
  return installedSlicers;
}

export async function launchSlicerJob(
  request: SlicerLaunchRequest
): Promise<SlicerLaunchResult> {
  const slicer = installedSlicers.find((candidate) => candidate.id === request.slicerId);

  if (!slicer) {
    return {
      accepted: false,
      summary: `Slicer ${request.slicerId} is not configured on this machine.`
    };
  }

  return {
    accepted: true,
    summary: `Prepared ${request.fileName} for ${slicer.displayName} on ${request.printerId}.`
  };
}
