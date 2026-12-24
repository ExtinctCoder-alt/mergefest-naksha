import { loadCampusOverview } from './campus-overview-asset.ts';
import {
  activeOverviewSelection,
  campusHeight,
  campusWidth,
  nearestDot,
  overviewView,
  projectCampusPoint,
  syncOverviewList,
  syncOverviewMarkers,
  type OverviewMarker,
} from './campus-projection.ts';
import type { CategoryFilters } from './category-filters.ts';
import { CATEGORIES } from './categories.ts';
import type { MappedBuilding } from './buildings.ts';
import type { MapResult } from './map-search.ts';
import type { RoadClosure } from './closures.ts';
import { roadGeometry } from './closed-roads.ts';
import { featureZoom, pointsFrame, projectFeature, type OverviewFrame } from './overview-feature.ts';
import type { Place } from './places.ts';
import './campus-overview.css';

const ns = 'http://www.w3.org/2000/svg';

export type OverviewSelection = Place | MappedBuilding | MapResult | RoadClosure;

export interface OverviewControls {
  select: (selection?: OverviewSelection) => void;
  roads: (roads: RoadClosure[], selected?: RoadClosure) => void;
  highlight: (placeIds?: readonly string[]) => void;
  filter: (filters: CategoryFilters) => void;
  refreshLabels: () => void;
}

export async function mountOverview(
  mapRoot: URL,
  places: Place[],
  choose: (place: Place) => void,
  initialFilters?: Pick<CategoryFilters, 'isEnabled'>,
  getPlaceName: (place: Place) => string = (place) => place.properties.name,
): Promise<OverviewControls | undefined> {
  const svg = await loadCampusOverview(mapRoot);
  if (!svg) return;

  const panel = document.createElement('div');
  panel.className = 'campus-overview';
  const credit = document.createElement('a');
  credit.href = 'https://www.openstreetmap.org/copyright';
  credit.textContent = '© OpenStreetMap contributors';
  panel.append(svg, credit);

  const stretches = document.createElementNS(ns, 'g');
  stretches.setAttribute('class', 'closed-roads');
  svg.append(stretches);
  const dotTitles: Array<{ place: Place; title: SVGTitleElement }> = [];
  const dots: OverviewMarker<SVGCircleElement, Place>[] = places.map(place => {
    const [x, y] = projectCampusPoint(...place.geometry.coordinates);
    const dot = document.createElementNS(ns, 'circle');
    dot.setAttribute('cx', String(x));
    dot.setAttribute('cy', String(y));
    const category = CATEGORIES[place.properties.category];
    dot.style.setProperty('--dot-light', category.color);
    dot.style.setProperty('--dot-dark', category.darkColor);
    const title = document.createElementNS(ns, 'title');
    title.textContent = getPlaceName(place);
    dotTitles.push({ place, title });
    dot.append(title);
    svg.append(dot);
    return { place, dot, x, y, visible: true };
  });

  if (initialFilters) syncOverviewMarkers(dots, initialFilters);

  const ring = document.createElementNS(ns, 'circle');
  ring.setAttribute('class', 'selection-ring');
  const overlay = document.createElementNS(ns, 'g');
  overlay.setAttribute('class', 'overview-feature');
  const point = document.createElementNS(ns, 'circle');
  const halo = document.createElementNS(ns, 'circle');
  halo.setAttribute('class', 'halo');
  let feature: ReturnType<typeof projectFeature> | undefined;
  let frame: OverviewFrame | undefined;
  let listIds: Set<string> | undefined;
  let autoFit = false;
  let selected: typeof dots[number] | undefined;
  let zoom = 1;
  let centerX = campusWidth / 2;
  let centerY = campusHeight / 2;
  let scale = 0;

  const draw = () => {
    const { width, height } = svg.getBoundingClientRect();
    if (!width || !height) return;
    if (autoFit && frame) {
      zoom = featureZoom(frame, width, height);
      centerX = frame.x;
      centerY = frame.y;
    }
    const view = overviewView(width, height, zoom, centerX, centerY);
    if (view.scale !== scale) {
      scale = view.scale;
      for (const { dot } of dots) dot.setAttribute('r', String(6 / scale));
      ring.setAttribute('r', String(12 / scale));
      point.setAttribute('r', String(8 / scale));
      halo.setAttribute('r', String(13 / scale));
      for (const end of stretches.querySelectorAll('circle')) end.setAttribute('r', String(5 / scale));
    }
    centerX = view.x;
    centerY = view.y;
    svg.setAttribute('viewBox', [centerX - view.w / 2, centerY - view.h / 2, view.w, view.h].join(' '));
    plus.disabled = zoom === 8;
    minus.disabled = zoom === 1;
  };

  const renderSelection = () => {
    ring.remove();
    for (const marker of dots) marker.dot.classList.remove('selected');
    const active = activeOverviewSelection(selected);
    if (active) {
      active.dot.classList.add('selected');
      ring.setAttribute('cx', String(active.x));
      ring.setAttribute('cy', String(active.y));
      svg.append(active.dot, ring);
    }
  };

  const renderList = () => {
    const highlighted = syncOverviewList(dots, listIds);
    for (const marker of highlighted) svg.append(marker.dot);
    return highlighted;
  };

  function focusSelection() {
    const active = frame ?? activeOverviewSelection(selected);
    if (active) {
      centerX = active.x;
      centerY = active.y;
    }
    draw();
  }

  function control(label: string, content: string | SVGSVGElement, action: () => void) {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label', label);
    button.title = label;
    button.append(content);
    button.addEventListener('click', action);
    panel.append(button);
    return button;
  }
  const plus = control('Zoom in', '+', () => {
    autoFit = false;
    zoom *= 2;
    if (zoom === 2) focusSelection();
    else draw();
  });
  const minus = control('Zoom out', '−', () => { autoFit = false; zoom /= 2; draw(); });
  const fitIcon = document.createElementNS(ns, 'svg');
  fitIcon.setAttribute('viewBox', '0 0 24 24');
  fitIcon.setAttribute('width', '20');
  fitIcon.setAttribute('height', '20');
  fitIcon.setAttribute('aria-hidden', 'true');
  const corners = document.createElementNS(ns, 'path');
  corners.setAttribute('d', 'M9 4H4v5 M15 4h5v5 M4 15v5h5 M20 15v5h-5');
  corners.setAttribute('fill', 'none');
  corners.setAttribute('stroke', 'currentColor');
  corners.setAttribute('stroke-width', '2');
  fitIcon.append(corners);
  control('Show whole campus', fitIcon, () => {
    autoFit = false;
    zoom = 1;
    draw();
  });

  let drag: { id: number; x: number; y: number; moved: boolean } | undefined;
  // The SVG handles taps and pans via pointer events. A native fling here can
  // swallow the next tap on a control in Chrome, even with touch-action: none.
  svg.addEventListener('touchstart', event => event.preventDefault(), { passive: false });
  svg.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    svg.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
  });
  svg.addEventListener('pointermove', event => {
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    if (zoom === 1) return;
    autoFit = false;
    drag.x = event.clientX;
    drag.y = event.clientY;
    centerX -= dx / scale;
    centerY -= dy / scale;
    draw();
  });
  svg.addEventListener('lostpointercapture', () => { drag = undefined; });
  svg.addEventListener('pointerup', event => {
    if (!drag || drag.id !== event.pointerId || drag.moved) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM()!.inverse());
    const visibleDots = dots.filter(marker => marker.visible);
    const nearest = nearestDot(visibleDots, point, scale);
    if (nearest) choose(nearest.place);
  });

  document.querySelector('#no-webgl')!.before(panel);
  document.body.classList.add('has-overview');
  new ResizeObserver(draw).observe(svg);
  return {
    roads(roads, selected) {
      stretches.replaceChildren();
      for (const road of roads) {
        const group = document.createElementNS(ns, 'g');
        group.classList.toggle('selected', road === selected);
        const path = document.createElementNS(ns, 'path');
        path.setAttribute('d', projectFeature(roadGeometry(road)).paths[0]!);
        group.append(path, path.cloneNode());
        for (const point of [road.line[0]!, road.line.at(-1)!]) {
          const [x, y] = projectCampusPoint(...point);
          const end = document.createElementNS(ns, 'circle');
          end.setAttribute('cx', String(x));
          end.setAttribute('cy', String(y));
          end.setAttribute('r', String(5 / scale));
          group.append(end);
        }
        stretches.append(group);
      }
    },
    select(selection) {
      overlay.remove();
      overlay.replaceChildren();
      selected = dots.find(marker => marker.place === selection);
      renderSelection();
      feature = undefined;
      frame = undefined;
      autoFit = false;
      if (selection && 'line' in selection) {
        feature = projectFeature(roadGeometry(selection));
        frame = feature;
        autoFit = true;
      } else if (selection && 'osm' in selection) {
        feature = projectFeature(selection.geometry);
        frame = feature;
        autoFit = true;
        if (selection.geometry.type === 'Point') {
          for (const circle of [point, halo]) {
            circle.setAttribute('cx', String(feature.x));
            circle.setAttribute('cy', String(feature.y));
            overlay.append(circle);
          }
        } else {
          for (const d of feature.paths) {
            const path = document.createElementNS(ns, 'path');
            path.setAttribute('d', d);
            path.setAttribute('class', selection.geometry.type === 'MultiLineString' ? 'route' : 'outline');
            overlay.append(path);
          }
        }
        svg.append(overlay);
      }
      if (zoom === 1) draw();
      else focusSelection();
    },
    highlight(placeIds) {
      listIds = placeIds?.length ? new Set(placeIds) : undefined;
      const highlighted = renderList();
      renderSelection();
      if (listIds) {
        frame = pointsFrame(highlighted);
        autoFit = true;
      } else if (!feature) {
        frame = undefined;
        autoFit = false;
      }
      draw();
    },
    filter(filters: CategoryFilters) {
      syncOverviewMarkers(dots, filters);
      const highlighted = renderList();
      renderSelection();
      if (listIds) {
        frame = pointsFrame(highlighted);
        if (autoFit) draw();
      }
    },
    refreshLabels() {
      for (const { place, title } of dotTitles) {
        title.textContent = getPlaceName(place);
      }
    },
  };
}
