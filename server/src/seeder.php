<?php
// Creates the tables and loads the seed records.

declare(strict_types=1);

function seed_database(PDO $pdo): array
{
    $root = dirname(__DIR__);
    $pdo->exec(file_get_contents($root . '/database/schema.sql'));
    $data = require $root . '/database/seed_data.php';

    $pdo->beginTransaction();
    try {
        $setting = $pdo->prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
        foreach ($data['settings'] as $key => $value) {
            $setting->execute([$key, $value]);
        }

        $stop = $pdo->prepare(
            'INSERT INTO stops (id, name, kind, x, y, label_side, map_name, extra_label, extra_side)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        foreach ($data['stops'] as $row) {
            $stop->execute($row);
        }

        $route = $pdo->prepare(
            'INSERT INTO routes (id, name, color, is_loop, lap_minutes, shuttles, peak_shuttles, seats, sort_order)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        $routeStop = $pdo->prepare('INSERT INTO route_stops (route_id, seq, stop_id, minutes) VALUES (?, ?, ?, ?)');
        $routePath = $pdo->prepare('INSERT INTO route_path (route_id, seq, stop_id, x, y) VALUES (?, ?, ?, ?, ?)');

        foreach ($data['routes'] as $order => $r) {
            $route->execute([
                $r['id'], $r['name'], $r['color'], $r['loop'] ? 1 : 0, $r['lap'],
                $r['shuttles'], $r['peak_shuttles'], $r['seats'], $order,
            ]);
            foreach ($r['stops'] as $seq => [$stopId, $minutes]) {
                $routeStop->execute([$r['id'], $seq, $stopId, $minutes]);
            }
            foreach ($r['path'] as $seq => $point) {
                is_array($point)
                    ? $routePath->execute([$r['id'], $seq, null, $point[0], $point[1]])
                    : $routePath->execute([$r['id'], $seq, $point, null, null]);
            }
        }

        $day = $pdo->prepare('INSERT INTO service_days (day, label, first_departure, last_departure) VALUES (?, ?, ?, ?)');
        $window = $pdo->prepare('INSERT INTO service_windows (day, kind, starts, ends, flow) VALUES (?, ?, ?, ?, ?)');
        foreach ($data['service'] as $key => $s) {
            $day->execute([$key, $s['label'], $s['first'], $s['last']]);
            foreach ($s['peaks'] as [$from, $to, $flow]) {
                $window->execute([$key, 'peak', $from, $to, $flow]);
            }
            foreach ($s['pauses'] as [$from, $to]) {
                $window->execute([$key, 'pause', $from, $to, null]);
            }
        }

        $pdo->commit();
    } catch (Throwable $error) {
        $pdo->rollBack();
        throw $error;
    }

    return [
        'stops' => count($data['stops']),
        'routes' => count($data['routes']),
        'days' => count($data['service']),
    ];
}
