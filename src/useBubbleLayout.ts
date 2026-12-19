import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from 'd3-force'
import type { Simulation, SimulationLinkDatum } from 'd3-force'
import type { Concept } from './types'

export interface Point {
    x: number;
    y: number;
}

/**
 * The frame the bubbles live in. Fixed rather than fitted to the cluster: a
 * viewBox recomputed every tick would zoom the whole board in and out as the
 * bubbles move, which reads as the camera lurching rather than the bubbles
 * drifting.
 */
export const VIEW_WIDTH = 1560;
export const VIEW_HEIGHT = 800;

export interface Frame {
    width: number;
    height: number;
}

export const LANDSCAPE: Frame = { width: VIEW_WIDTH, height: VIEW_HEIGHT };

/**
 * The frame on a phone held upright.
 *
 * The landscape frame on a screen that tall and narrow shrinks to fit its
 * width, which drew every bubble a quarter of its size: thirty pixels across,
 * under a finger twice that. Turned on its side and a little smaller, the same
 * board fills the screen and the bubbles come out at twice that.
 */
export const PORTRAIT: Frame = { width: 700, height: 1020 };

/** And on its side, beside a column of controls: see `landscape.css`. */
export const SIDEWAYS: Frame = { width: 1100, height: 650 };

const UPRIGHT_PHONE = '(max-width: 700px) and (orientation: portrait)';
const SIDEWAYS_PHONE = '(max-height: 500px) and (orientation: landscape)';

/** Which frame the screen wants, and the other one if the phone is turned. */
export function useFrame(portrait: Frame = PORTRAIT): Frame {
    const matches = (query: string) => window.matchMedia?.(query)?.matches ?? false;
    const held = (): 'upright' | 'sideways' | 'flat' => (matches(UPRIGHT_PHONE) ? 'upright' : matches(SIDEWAYS_PHONE) ? 'sideways' : 'flat');
    const [way, setWay] = useState(held);
    useEffect(() => {
        const lists = [UPRIGHT_PHONE, SIDEWAYS_PHONE].map((query) => window.matchMedia?.(query));
        const changed = () => setWay(held());
        for (const list of lists) list?.addEventListener?.('change', changed);
        return () => { for (const list of lists) list?.removeEventListener?.('change', changed); };
    }, []);
    return { upright: portrait, sideways: SIDEWAYS, flat: LANDSCAPE }[way];
}

/**
 * The hard minimum between two bubbles. Deliberately small: when collision is
 * what sets the spacing, every bubble ends up at exactly this distance from its
 * neighbours and the board comes out as a honeycomb. Repulsion sets the real
 * spacing, and collision only stops bubbles overlapping when it is crowded.
 */
export const BUBBLE_GAP = 6;

const CENTRE: Point = { x: 0, y: 0 };

/** How warm the simulation is kept while a bubble is being dragged. */
const DRAG_HEAT = 0.3;

/** Clear space left between two members of a found group. */
const GROUP_GAP = 18;

/**
 * Keeps a bubble inside the frame.
 *
 * Tuning the forces alone is not enough: measured over four hundred layouts the
 * bubbles peak at 577 from the centre on the way to their places, against a
 * frame that stops at 400. Holding them at the wall makes it true by
 * construction rather than true on average.
 */
function clamp(value: number, limit: number): number {
    return Math.max(-limit, Math.min(value, limit));
}

interface LayoutNode {
    index?: number;
    x: number;
    y: number;
    fx?: number | null;
    fy?: number | null;
}

/** A pair of bubbles held together because their group has been found. */
export interface Tie {
    from: number;
    to: number;
}

export interface Layout {
    points: Point[];
    /** True once the board has stopped moving and can be aimed at. */
    settled: boolean;
    /** Takes hold of a bubble, pinning it under the pointer. */
    grab: (index: number) => void;
    /** Moves the held bubble, in viewBox coordinates. */
    dragTo: (index: number, point: Point) => void;
    /** Lets go, handing the bubble back to the simulation. */
    release: (index: number) => void;
}

/**
 * Where a bubble starts: scattered loosely rather than piled on the centre.
 *
 * Starting them on one spot looks dramatic for a frame and then throws them
 * clean off the screen — with this much repulsion they reach nearly four times
 * the width of the frame before the pull to the centre wins them back.
 */
function huddle(): LayoutNode {
    return { x: (Math.random() - 0.5) * 400, y: (Math.random() - 0.5) * 400 };
}

/** Holds every bubble inside the frame, edges included. */
function hold(nodes: LayoutNode[], radii: number[], frame: Frame): void {
    nodes.forEach((node, i) => {
        const radius = radii[i] ?? 0;
        node.x = clamp(node.x, frame.width / 2 - radius);
        node.y = clamp(node.y, frame.height / 2 - radius);
    });
}

function prefersReducedMotion(): boolean {
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/**
 * Lays the bubbles out by simulation, drawing every tick, and lets them be
 * dragged around.
 *
 * The simulation is animated rather than run to completion: watching them
 * jostle into place is most of the character of the board. It does come to
 * rest, though — a bubble that never stops moving is a bubble that is annoying
 * to aim at, and the first version of this game was unplayable for exactly
 * that reason.
 *
 * Only coordinates are returned, never the concepts themselves. Positions
 * arrive a frame behind a new board, and pairing them with concepts here would
 * mean rendering the previous board's names for that frame.
 */
export function useBubbleLayout(
    concepts: Concept[],
    radii: number[],
    ties: Tie[] = [],
    shape: Frame = LANDSCAPE,
): Layout {
    // Everything the simulation is keyed on is compared by value, never by
    // array identity. App rebuilds its concepts array on every render, so
    // identity changes on every click — and restarting the simulation then
    // re-scatters the whole board, which reads as a refresh.
    const conceptsKey = concepts.map((concept) => concept.name).join('\u0000');
    const radiiKey = radii.join(',');
    const tiesKey = ties.map((tie) => `${tie.from}-${tie.to}`).join(',');

    // Where each concept already sits, so a bubble that was on the board before
    // is still in the same place after. Only a concept that has just been dealt
    // comes in cold, which is what lets the new ones arrive beside the others
    // rather than the board dealing itself again.
    const placed = useRef(new Map<string, LayoutNode>());
    const nodes = useMemo<LayoutNode[]>(() => {
        const next = concepts.map((concept) => placed.current.get(concept.name) ?? huddle());
        placed.current = new Map(concepts.map((concept, i) => [concept.name, next[i]]));
        return next;
        // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by value, see above
    }, [conceptsKey]);
    const [points, setPoints] = useState<Point[]>([]);

    const [settled, setSettled] = useState(false);
    const simulation = useRef<Simulation<LayoutNode, undefined> | null>(null);
    const running = useRef(false);
    const frame = useRef(0);

    // Restarts the drawing loop. The loop ends itself once the board settles,
    // so anything that disturbs it — a drag, above all — has to wake it again.
    const wake = useCallback(() => {
        const sim = simulation.current;
        if (!sim || running.current || prefersReducedMotion()) return;

        running.current = true;
        setSettled(false);
        const step = () => {
            sim.tick();
            hold(nodes, radii, shape);
            setPoints(nodes.map((node) => ({ x: node.x, y: node.y })));

            if (sim.alpha() > sim.alphaMin()) {
                frame.current = requestAnimationFrame(step);
            } else {
                running.current = false;
                setSettled(true);
            }
        };
        frame.current = requestAnimationFrame(step);
    }, [nodes, shape]);

    useEffect(() => {
        // The pull is weaker along the frame's long side, so the cluster comes
        // out the shape of the frame it has to fit in.
        const upright = shape.height > shape.width;
        const links: SimulationLinkDatum<LayoutNode>[] = ties.map((tie) => ({
            source: tie.from,
            target: tie.to,
        }));

        const sim = forceSimulation(nodes)
            // Found groups pull themselves together, so the board shows at a
            // glance what has been worked out.
            .force('ties', forceLink<LayoutNode, SimulationLinkDatum<LayoutNode>>(links)
                .distance((link) => {
                    const from = typeof link.source === 'object' ? link.source : nodes[link.source as number];
                    const to = typeof link.target === 'object' ? link.target : nodes[link.target as number];
                    return (radii[nodes.indexOf(from)] ?? 0) + (radii[nodes.indexOf(to)] ?? 0) + GROUP_GAP;
                })
                .strength(0.6))
            .force('towardsCentreX', forceX(CENTRE.x).strength(upright ? 0.09 : 0.06))
            .force('towardsCentreY', forceY(CENTRE.y).strength(upright ? 0.05 : 0.16))
            // Strong enough that the distance between bubbles is settled by
            // repulsion against this pull, rather than by collision. That is
            // what gives the uneven spacing a graph has and a packed tray of
            // marbles does not.
            // Repulsion follows size as well: a bubble that draws small should
            // push its neighbours away a little rather than a lot, or the
            // finished ones keep the whole board spread out.
            .force('spread', forceManyBody<LayoutNode>().strength((_, i) => {
                const share = (radii[i] ?? 0) / Math.max(...radii, 1);
                return -1400 * share * share;
            }))
            // Each bubble takes the room it actually draws, so a finished one
            // shrinking really does free up space rather than only looking it.
            .force('collide', forceCollide<LayoutNode>((_, i) => (radii[i] ?? 0) + BUBBLE_GAP).strength(0.9))
            .alphaDecay(0.028)
            // Heavier damping than d3's default, which lets the bubbles
            // overshoot far outside the frame on the way to their places.
            .velocityDecay(0.75)
            // Stops once the movement is no longer visible. The default would
            // keep ticking imperceptibly for another second and a half, which
            // costs nothing on screen and makes every end-to-end click wait.
            .alphaMin(0.01)
            .stop();

        simulation.current = sim;
        setPoints(nodes.map((node) => ({ x: node.x, y: node.y })));

        if (prefersReducedMotion()) {
            // Held at every step, as the drawn version is. Held only at the
            // end, whatever had wandered past a wall was folded back onto the
            // same few spots along it, one bubble on top of another.
            for (let step = 0; step < 400; step++) {
                sim.tick();
                hold(nodes, radii, shape);
            }
            setPoints(nodes.map((node) => ({ x: node.x, y: node.y })));
            setSettled(true);
            return;
        }

        wake();

        return () => {
            cancelAnimationFrame(frame.current);
            running.current = false;
            simulation.current = null;
        };
    }, [nodes, radiiKey, tiesKey, wake, shape]);

    // Taking hold pins the bubble but does not stir the board. A plain click is
    // a grab and a release with nothing in between, and it should leave a
    // settled board exactly as it was.
    const grab = useCallback((index: number) => {
        const node = nodes[index];
        if (!node) return;

        node.fx = node.x;
        node.fy = node.y;
    }, [nodes]);

    const dragTo = useCallback((index: number, point: Point) => {
        const node = nodes[index];
        if (!node) return;

        node.fx = point.x;
        node.fy = point.y;
        simulation.current?.alphaTarget(DRAG_HEAT);
        wake();
    }, [nodes, wake]);

    const release = useCallback((index: number) => {
        const node = nodes[index];
        if (!node) return;

        node.fx = null;
        node.fy = null;
        simulation.current?.alphaTarget(0);
        wake();
    }, [nodes, wake]);

    return { points, settled, grab, dragTo, release };
}
