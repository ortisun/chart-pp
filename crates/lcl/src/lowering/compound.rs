//! Place a forest of groups from its leaves up. A block stores its leaves in local
//! coordinates. The first fixed descendant anchors the block in scene coordinates.
use std::collections::{BTreeMap, VecDeque};

use super::{Appearance, LAYOUT_MARGIN, pair, property};
use crate::layout::{self, Direction, Places};

type Point = [i64; 2];
type Edge = (usize, usize);
const PAD: i64 = 20; // FRAME_PADDING in the runtime.

fn add(a: Point, b: Point) -> Point {
    [a[0] + b[0], a[1] + b[1]]
}
fn sub(a: Point, b: Point) -> Point {
    [a[0] - b[0], a[1] - b[1]]
}

struct Block {
    is_leaf: bool,
    size: Point,
    anchor: Option<Point>,
    leaves: Vec<(usize, Point)>,
    routes: Vec<(usize, Vec<Point>)>,
}

fn centered(viewport: Point, extent: Point) -> Point {
    [0, 1].map(|i| ((viewport[i] - extent[i]) / 2).max(LAYOUT_MARGIN))
}

/// The root stands in the view. Each child group takes part in the graph of its
/// parent as one box. A connector crossing a boundary is drawn between the actual
/// members by the player, never between ports on the synthetic boxes.
pub(super) fn place(
    appearances: &[Appearance],
    boxes: &[usize],
    sizes: &[Point],
    edges: &[Edge],
    direction: Direction,
    viewport: Point,
) -> Places {
    if boxes.len() > layout::MOST_BOXES
        || appearances.iter().filter(|a| a.members.is_some()).count() > layout::MOST_BOXES
        || !appearances
            .iter()
            .any(|a| a.members.is_some() || property(a, "at").is_some())
    {
        let mut p = layout::arrange(sizes, edges, direction);
        let shift = centered(viewport, p.extent);
        for point in
            p.at.iter_mut()
                .chain(p.routes.iter_mut().flatten().flatten())
        {
            *point = add(*point, shift);
        }
        return p;
    }
    let root = appearances.len();
    let names: BTreeMap<_, _> = appearances
        .iter()
        .enumerate()
        .map(|(i, a)| (a.name.as_str(), i))
        .collect();
    let mut owner = vec![root; root];
    // Overlapping groups are legal for animation. Assign a member to just the
    // first group for layout so that its position can never be written twice.
    for (i, a) in appearances.iter().enumerate() {
        for name in a.members.iter().flatten() {
            if let Some(&j) = names.get(name.as_str())
                && owner[j] == root
            {
                owner[j] = i;
            }
        }
    }
    let mut children = vec![Vec::new(); root + 1];
    let mut blocks: Vec<Option<Block>> = (0..root).map(|_| None).collect();
    for (k, &i) in boxes.iter().enumerate() {
        blocks[i] = Some(Block {
            is_leaf: true,
            size: sizes[k],
            anchor: pair(property(&appearances[i], "at")),
            leaves: vec![(k, [0, 0])],
            routes: vec![],
        });
    }
    for i in 0..root {
        if blocks[i].is_some() || appearances[i].members.is_some() {
            children[owner[i]].push(i);
        }
    }
    let mut remaining: Vec<_> = children.iter().map(Vec::len).collect();
    let mut queue: VecDeque<_> = (0..root).filter(|&i| remaining[i] == 0).collect();
    while let Some(i) = queue.pop_front() {
        if appearances[i].members.is_some() {
            let parts: Vec<_> = children[i]
                .iter()
                .filter_map(|&j| blocks[j].take())
                .collect();
            let fixed =
                pair(property(&appearances[i], "at")).zip(pair(property(&appearances[i], "size")));
            if !parts.is_empty() || fixed.is_some() {
                let pad = if property(&appearances[i], "shape").is_some() {
                    PAD
                } else {
                    0
                };
                blocks[i] = Some(pack(parts, edges, direction, pad, fixed, None));
            }
        }
        if blocks[i].is_some() || appearances[i].members.is_some() {
            let parent = owner[i];
            remaining[parent] -= 1;
            if parent != root && remaining[parent] == 0 {
                queue.push_back(parent);
            }
        }
    }
    let parts = children[root]
        .iter()
        .filter_map(|&i| blocks[i].take())
        .collect();
    let block = pack(parts, edges, direction, 0, None, Some(viewport));
    let mut result = Places {
        at: vec![[0, 0]; boxes.len()],
        extent: block.size,
        routes: vec![None; edges.len()],
    };
    let origin = block.anchor.unwrap_or_default();
    for (i, at) in block.leaves {
        result.at[i] = add(origin, at);
    }
    for (i, points) in block.routes {
        result.routes[i] = Some(points.into_iter().map(|p| add(origin, p)).collect());
    }
    result
}

/// Arrange siblings, then carry their positions and internal routes into one frame.
fn pack(
    parts: Vec<Block>,
    edges: &[Edge],
    direction: Direction,
    pad: i64,
    container: Option<(Point, Point)>,
    viewport: Option<Point>,
) -> Block {
    let mut index = BTreeMap::new();
    for (i, part) in parts.iter().enumerate() {
        for &(leaf, _) in &part.leaves {
            index.insert(leaf, i);
        }
    }
    let (ids, links): (Vec<_>, Vec<_>) = edges
        .iter()
        .enumerate()
        .filter_map(|(k, (a, b))| {
            let (&from, &to) = (index.get(a)?, index.get(b)?);
            (from != to).then_some((k, (from, to)))
        })
        .unzip();
    let sizes: Vec<_> = parts.iter().map(|p| p.size).collect();
    let graph = layout::arrange(&sizes, &links, direction);
    let pin = parts
        .iter()
        .zip(&graph.at)
        .find_map(|(part, &at)| part.anchor.map(|p| sub(p, at)));
    let start = if let Some(view) = viewport {
        centered(view, graph.extent)
    } else if let Some((at, size)) = container {
        add(
            at,
            [0, 1].map(|i| ((size[i] - graph.extent[i]) / 2).max(PAD)),
        )
    } else {
        pin.unwrap_or_default()
    };
    let mut at: Vec<_> = graph.at.iter().map(|&p| add(p, start)).collect();
    let mut reserved = Vec::new();
    for (i, part) in parts.iter().enumerate() {
        if let Some(anchor) = part.anchor {
            at[i] = anchor;
            reserved.push((anchor, part.size));
        }
    }
    if pin.is_some() {
        let axis = usize::from(matches!(direction, Direction::Left | Direction::Right));
        for (i, part) in parts.iter().enumerate() {
            if part.anchor.is_none() {
                at[i] = avoid(at[i], part.size, axis, &reserved);
                reserved.push((at[i], part.size));
            }
        }
    }
    let (origin, size) = container.unwrap_or_else(|| {
        let low = [0, 1].map(|i| at.iter().map(|p| p[i]).min().unwrap_or(0) - pad);
        let high = [0, 1].map(|i| {
            at.iter()
                .zip(&sizes)
                .map(|(p, s)| p[i] + s[i])
                .max()
                .unwrap_or(0)
                + pad
        });
        (low, sub(high, low))
    });
    let mut block = Block {
        is_leaf: false,
        size,
        anchor: (pin.is_some() || container.is_some() || viewport.is_some()).then_some(origin),
        leaves: vec![],
        routes: vec![],
    };
    for ((id, (a, b)), route) in ids.into_iter().zip(links).zip(graph.routes) {
        if let Some(points) = route
            && [a, b].iter().all(|&i| {
                parts[i].is_leaf && at[i] == add(graph.at[i], start) && parts[i].anchor.is_none()
            })
        {
            block.routes.push((
                id,
                points
                    .into_iter()
                    .map(|p| sub(add(p, start), origin))
                    .collect(),
            ));
        }
    }
    for (part, p) in parts.into_iter().zip(at) {
        let shift = sub(p, origin);
        block
            .leaves
            .extend(part.leaves.into_iter().map(|(k, p)| (k, add(p, shift))));
        block.routes.extend(
            part.routes
                .into_iter()
                .map(|(k, route)| (k, route.into_iter().map(|p| add(p, shift)).collect())),
        );
    }
    block
}

/// Sweep the occupied intervals across the flow. Finite even with coincident pins.
fn avoid(mut at: Point, size: Point, axis: usize, reserved: &[(Point, Point)]) -> Point {
    let other = 1 - axis;
    let mut intervals: Vec<_> = reserved
        .iter()
        .filter(|(p, s)| p[other] < at[other] + size[other] && at[other] < p[other] + s[other])
        .map(|(p, s)| (p[axis], p[axis] + s[axis]))
        .collect();
    intervals.sort_unstable();
    for (lo, hi) in intervals {
        if at[axis] < hi && lo < at[axis] + size[axis] {
            at[axis] = hi + layout::BOX_GAP;
        }
    }
    at
}
