<?php
// GET: the shuttle network (settings, stops, routes and service days).

declare(strict_types=1);

require dirname(__DIR__, 2) . '/src/bootstrap.php';
api_guard();
allow_methods(['GET']);

$pdo = db();

$settings = [];
foreach ($pdo->query('SELECT key, value FROM settings') as $row) {
    $settings[$row['key']] = is_numeric($row['value']) ? $row['value'] + 0 : $row['value'];
}

$stops = [];
foreach ($pdo->query('SELECT * FROM stops ORDER BY rowid') as $row) {
    $stop = [
        'id' => $row['id'],
        'name' => $row['name'],
        'kind' => $row['kind'],
        'x' => (int) $row['x'],
        'y' => (int) $row['y'],
        'label' => $row['label_side'],
    ];
    if ($row['map_name'] !== null) {
        $stop['mapName'] = $row['map_name'];
    }
    if ($row['extra_label'] !== null) {
        $stop['extraLabel'] = ['text' => $row['extra_label'], 'side' => $row['extra_side']];
    }
    $stops[] = $stop;
}

$routeStops = $pdo->prepare('SELECT stop_id, minutes FROM route_stops WHERE route_id = ? ORDER BY seq');
$routePath = $pdo->prepare('SELECT stop_id, x, y FROM route_path WHERE route_id = ? ORDER BY seq');

$routes = [];
foreach ($pdo->query('SELECT * FROM routes ORDER BY sort_order') as $row) {
    $routeStops->execute([$row['id']]);
    $routePath->execute([$row['id']]);

    $route = [
        'id' => $row['id'],
        'name' => $row['name'],
        'color' => $row['color'],
        'loop' => (bool) $row['is_loop'],
        'shuttles' => (int) $row['shuttles'],
        'peakShuttles' => (int) $row['peak_shuttles'],
        'seats' => (int) $row['seats'],
        'stops' => array_map(
            fn(array $s): array => [$s['stop_id'], (int) $s['minutes']],
            $routeStops->fetchAll()
        ),
        'path' => array_map(
            fn(array $p): string|array => $p['stop_id'] ?? [(int) $p['x'], (int) $p['y']],
            $routePath->fetchAll()
        ),
    ];
    if ($row['is_loop']) {
        $route['lapMinutes'] = (int) $row['lap_minutes'];
    }
    $routes[] = $route;
}

$windows = $pdo->prepare('SELECT kind, starts, ends, flow FROM service_windows WHERE day = ? ORDER BY starts');
$service = [];
foreach ($pdo->query('SELECT * FROM service_days') as $row) {
    $windows->execute([$row['day']]);
    $peaks = [];
    $pauses = [];
    foreach ($windows->fetchAll() as $w) {
        if ($w['kind'] === 'peak') {
            $peaks[] = [$w['starts'], $w['ends'], $w['flow']];
        } else {
            $pauses[] = [$w['starts'], $w['ends']];
        }
    }
    $service[$row['day']] = [
        'label' => $row['label'],
        'first' => $row['first_departure'],
        'last' => $row['last_departure'],
        'peaks' => $peaks,
        'pause' => $pauses,
    ];
}

json_response(200, [
    'settings' => $settings,
    'stops' => $stops,
    'routes' => $routes,
    'service' => $service,
]);
