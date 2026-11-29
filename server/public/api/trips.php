<?php
/*
 * Saved trips for the signed-in user.
 *   GET            list    GET ?id=7      one trip
 *   POST           create  PUT ?id=7      update    DELETE ?id=7  delete
 * Changes need the X-CSRF-Token header. Users can only touch their own trips.
 */

declare(strict_types=1);

require dirname(__DIR__, 2) . '/src/bootstrap.php';
api_guard();
allow_methods(['GET', 'POST', 'PUT', 'DELETE']);

$user = require_user();
$method = request_method();

if ($method !== 'GET') {
    require_csrf();
}

// ?id= must be a positive whole number when it is given.
function trip_id(bool $required): ?int
{
    $raw = $_GET['id'] ?? null;
    if ($raw === null) {
        if ($required) {
            json_error(400, 'Say which trip with ?id=.');
        }
        return null;
    }
    if (!is_string($raw) || !ctype_digit($raw) || (int) $raw < 1) {
        json_error(400, 'The trip id must be a positive whole number.');
    }
    return (int) $raw;
}

// Loads a trip and checks it belongs to the signed-in student.
function owned_trip(int $id, array $user): array
{
    $stmt = db()->prepare('SELECT * FROM saved_trips WHERE id = ?');
    $stmt->execute([$id]);
    $trip = $stmt->fetch();
    if (!$trip) {
        json_error(404, 'That trip does not exist. It may have been deleted.');
    }
    if ((int) $trip['user_id'] !== (int) $user['id']) {
        json_error(403, 'You can only view or change your own trips.');
    }
    return $trip;
}

// The days for a set of trip ids, as [trip id => ['mon', 'wed']].
function days_for(array $ids): array
{
    if ($ids === []) {
        return [];
    }
    $marks = implode(', ', array_fill(0, count($ids), '?'));
    $stmt = db()->prepare("SELECT trip_id, day FROM trip_days WHERE trip_id IN ($marks)");
    $stmt->execute(array_values($ids));
    $days = [];
    foreach ($stmt->fetchAll() as $row) {
        $days[(int) $row['trip_id']][] = $row['day'];
    }
    return $days;
}

function trip_json(int $id, array $user): array
{
    return trip_to_json(owned_trip($id, $user), days_for([$id])[$id] ?? []);
}

// Replaces a trip's days (inside the caller's transaction).
function save_days(int $id, array $days): void
{
    db()->prepare('DELETE FROM trip_days WHERE trip_id = ?')->execute([$id]);
    $insert = db()->prepare('INSERT INTO trip_days (trip_id, day) VALUES (?, ?)');
    foreach ($days as $day) {
        $insert->execute([$id, $day]);
    }
}

/* ---------- read ---------- */

if ($method === 'GET') {
    $id = trip_id(false);
    if ($id !== null) {
        json_response(200, ['trip' => trip_json($id, $user)]);
    }
    $stmt = db()->prepare('SELECT * FROM saved_trips WHERE user_id = ? ORDER BY trip_time, id');
    $stmt->execute([$user['id']]);
    $rows = $stmt->fetchAll();
    $days = days_for(array_map(fn(array $r): int => (int) $r['id'], $rows));
    json_response(200, ['trips' => array_map(
        fn(array $r): array => trip_to_json($r, $days[(int) $r['id']] ?? []),
        $rows
    )]);
}

/* ---------- create ---------- */

if ($method === 'POST') {
    [$clean, $errors] = validate_trip(read_json_body());
    if ($errors) {
        json_error(422, 'Check the highlighted fields.', $errors);
    }

    $count = db()->prepare('SELECT COUNT(*) FROM saved_trips WHERE user_id = ?');
    $count->execute([$user['id']]);
    if ((int) $count->fetchColumn() >= 20) {
        json_error(409, 'You can save up to 20 trips. Delete one to add another.');
    }

    // The trip and its days are saved together or not at all.
    db()->beginTransaction();
    $insert = db()->prepare(
        'INSERT INTO saved_trips (user_id, label, from_stop, to_stop, mode, trip_time, early_minutes, allow_changes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    $insert->execute([
        $user['id'], $clean['label'], $clean['from'], $clean['to'],
        $clean['mode'], $clean['time'], $clean['early'], $clean['allowChanges'] ? 1 : 0,
    ]);
    $id = (int) db()->lastInsertId();
    save_days($id, $clean['days']);
    db()->commit();

    header('Location: /api/trips.php?id=' . $id);
    json_response(201, ['trip' => trip_json($id, $user)]);
}

/* ---------- update ---------- */

if ($method === 'PUT') {
    $id = trip_id(true);
    owned_trip($id, $user);

    [$clean, $errors] = validate_trip(read_json_body());
    if ($errors) {
        json_error(422, 'Check the highlighted fields.', $errors);
    }

    db()->beginTransaction();
    $update = db()->prepare(
        "UPDATE saved_trips
            SET label = ?, from_stop = ?, to_stop = ?, mode = ?, trip_time = ?,
                early_minutes = ?, allow_changes = ?, updated_at = datetime('now')
          WHERE id = ? AND user_id = ?"
    );
    $update->execute([
        $clean['label'], $clean['from'], $clean['to'], $clean['mode'],
        $clean['time'], $clean['early'], $clean['allowChanges'] ? 1 : 0, $id, $user['id'],
    ]);
    save_days($id, $clean['days']);
    db()->commit();

    json_response(200, ['trip' => trip_json($id, $user)]);
}

/* ---------- delete ---------- */

if ($method === 'DELETE') {
    $id = trip_id(true);
    owned_trip($id, $user);

    $delete = db()->prepare('DELETE FROM saved_trips WHERE id = ? AND user_id = ?');
    $delete->execute([$id, $user['id']]);

    json_response(200, ['deleted' => $id]);
}
