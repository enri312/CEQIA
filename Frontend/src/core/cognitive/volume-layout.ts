import { memoryLayerLegend, type CognitiveVolumeNode, type RGB } from "./cognitive-volume";

export type VolumePosition = { x: number; y: number; z: number };

export type VolumeSection = {
  id: string;
  label: string;
  color: RGB;
  count: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
};

export function layoutVolume(nodes: readonly CognitiveVolumeNode[]) {
  const groups = memoryLayerLegend.map(layer => ({
    id: layer.id as string,
    label: layer.id === "self" ? "Perfil" : layer.label,
    color: layer.color,
    nodes: nodes.filter(node => node.memory?.layer === layer.id),
  })).filter(group => group.nodes.length > 0);
  const featured = groups.reduce<typeof groups[number] | undefined>((largest, group) =>
    !largest || group.nodes.length > largest.nodes.length ? group : largest, undefined);
  const dense = featured && featured.nodes.length >= 12 ? featured : undefined;
  const rest = groups.filter(group => group !== dense);
  const processes = nodes.filter(node => node.kind === "process");
  const rows: { weight: number; groups: typeof groups }[] = [];
  if (dense) rows.push({ weight: 1.8, groups: [dense] });
  for (let index = 0; index < rest.length; index += 3) {
    rows.push({ weight: 1, groups: rest.slice(index, index + 3) });
  }
  if (processes.length) rows.push({
    weight: .72,
    groups: [{ id: "process", label: "Procesos", color: [94, 234, 212], nodes: processes }],
  });

  const sections: VolumeSection[] = [];
  const points = new Map<string, VolumePosition & { spacing: number }>();
  const gap = .055;
  const width = 2.34;
  const height = Math.min(1.65, .58 + rows.length * .32);
  const availableHeight = height - Math.max(0, rows.length - 1) * gap;
  const totalWeight = rows.reduce((total, row) => total + row.weight, 0);
  let top = -height / 2;
  for (const row of rows) {
    const panelHeight = availableHeight * row.weight / totalWeight;
    const panelWidth = (width - (row.groups.length - 1) * gap) / row.groups.length;
    row.groups.forEach((group, index) => {
      const left = -width / 2 + index * (panelWidth + gap);
      sections.push({
        id: group.id, label: group.label, color: group.color, count: group.nodes.length,
        left, right: left + panelWidth, top, bottom: top + panelHeight,
      });
      const contentWidth = panelWidth - .16;
      const contentHeight = panelHeight * .61;
      const columns = Math.min(group.nodes.length, Math.max(1, Math.ceil(Math.sqrt(group.nodes.length * contentWidth / contentHeight))));
      const lines = Math.ceil(group.nodes.length / columns);
      const cellWidth = contentWidth / columns;
      const cellHeight = contentHeight / lines;
      const spacing = Math.min(cellWidth, cellHeight);
      [...group.nodes].sort((a, b) => a.id.localeCompare(b.id)).forEach((node, index) => {
        const line = Math.floor(index / columns);
        const length = Math.min(columns, group.nodes.length - line * columns);
        const col = index % columns;
        points.set(node.id, {
          x: left + panelWidth / 2 + (col - (length - 1) / 2) * cellWidth,
          y: top + panelHeight * .30 + (line + .5) * cellHeight,
          z: .035 + node.z * .042,
          spacing,
        });
      });
    });
    top += panelHeight + gap;
  }
  return { sections, points };
}
