<?php
/*
 * Server-side validation. Each function returns [clean values, errors],
 * with errors keyed by field name.
 */

declare(strict_types=1);

const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri'];

function setting(string $key): string
{
    static $settings = null;
    if ($settings === null) {
        $settings = db()->query('SELECT key, value FROM settings')->fetchAll(PDO::FETCH_KEY_PAIR);
    }
    return $settings[$key] ?? '';
}

// Trims and squeezes spaces; returns null for non-strings.
function clean_text(mixed $value): ?string
{
    if (!is_string($value)) {
        return null;
    }
    return trim(preg_replace('/\s+/u', ' ', $value) ?? '');
}

function valid_time(mixed $value): bool
{
    return is_string($value) && preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $value) === 1;
}

function stop_exists(string $id): bool
{
    $stmt = db()->prepare('SELECT 1 FROM stops WHERE id = ?');
    $stmt->execute([$id]);
    return (bool) $stmt->fetchColumn();
}

/* ---------- saved trips ---------- */

function validate_trip(array $in): array
{
    $errors = [];
    $clean = [];

    $label = clean_text($in['label'] ?? null);
    if ($label === null || $label === '') {
        $errors['label'] = 'Give the trip a name, such as “Monday lab”.';
    } elseif (mb_strlen($label) > 60) {
        $errors['label'] = 'Keep the name to 60 characters or fewer.';
    } elseif (preg_match('/[\x00-\x1F\x7F]/u', $label)) {
        $errors['label'] = 'The name contains characters that are not allowed.';
    }
    $clean['label'] = $label;

    $from = $in['from'] ?? null;
    if (!is_string($from) || $from === '') {
        $errors['from'] = 'Choose where you start.';
    } elseif (!stop_exists($from)) {
        $errors['from'] = 'That stop does not exist.';
    }
    $clean['from'] = $from;

    $to = $in['to'] ?? null;
    if (!is_string($to) || $to === '') {
        $errors['to'] = 'Choose where you are going.';
    } elseif (!stop_exists($to)) {
        $errors['to'] = 'That stop does not exist.';
    } elseif ($to === $from) {
        $errors['to'] = 'Choose a destination different from where you start.';
    }
    $clean['to'] = $to;

    $days = $in['days'] ?? null;
    if (!is_array($days) || $days === [] || !array_is_list($days)
        || array_filter($days, 'is_string') !== $days) {
        $errors['days'] = 'Pick at least one day.';
    } elseif (array_diff($days, WEEKDAYS) !== [] || count($days) > 5) {
        $errors['days'] = 'Shuttles only run Monday to Friday.';
    } else {
        // Keep each day once, in week order.
        $days = array_values(array_intersect(WEEKDAYS, $days));
    }
    $clean['days'] = $days;

    $mode = $in['mode'] ?? null;
    if (!in_array($mode, ['arrive', 'depart'], true)) {
        $errors['mode'] = 'Choose “Arrive by” or “Leave after”.';
    }
    $clean['mode'] = $mode;

    $time = $in['time'] ?? null;
    if (!valid_time($time)) {
        $errors['time'] = 'Enter a time such as 08:00.';
    } elseif ($time < setting('serviceStart') || $time > setting('serviceEnd')) {
        $errors['time'] = 'Pick a time between 6:00 am and 11:00 pm.';
    }
    $clean['time'] = $time;

    $early = $in['early'] ?? 5;
    if (is_string($early) && ctype_digit($early)) {
        $early = (int) $early;
    }
    if (!is_int($early) || $early < 0 || $early > 30) {
        $errors['early'] = 'Use a whole number of minutes from 0 to 30.';
    }
    $clean['early'] = $early;

    $changes = $in['allowChanges'] ?? true;
    if (!is_bool($changes)) {
        $errors['allowChanges'] = 'Allow changes must be true or false.';
    }
    $clean['allowChanges'] = $changes;

    return [$clean, $errors];
}

// Turns a database row (plus its days) into the shape the browser uses.
function trip_to_json(array $row, array $days): array
{
    return [
        'id' => (int) $row['id'],
        'label' => $row['label'],
        'from' => $row['from_stop'],
        'to' => $row['to_stop'],
        'days' => array_values(array_intersect(WEEKDAYS, $days)),
        'mode' => $row['mode'],
        'time' => $row['trip_time'],
        'early' => (int) $row['early_minutes'],
        'allowChanges' => (bool) $row['allow_changes'],
        'createdAt' => $row['created_at'],
        'updatedAt' => $row['updated_at'],
    ];
}

/* ---------- accounts ---------- */

function validate_registration(array $in): array
{
    $errors = [];

    $name = clean_text($in['name'] ?? null);
    if ($name === null || $name === '') {
        $errors['name'] = 'Enter your name.';
    } elseif (mb_strlen($name) > 40) {
        $errors['name'] = 'Keep your name to 40 characters or fewer.';
    }

    $email = clean_text($in['email'] ?? null);
    if ($email === null || $email === '' || strlen($email) > 120 || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        $errors['email'] = 'Enter a valid email address.';
    }

    $password = $in['password'] ?? null;
    if (!is_string($password) || strlen($password) < 8) {
        $errors['password'] = 'Use at least 8 characters.';
    } elseif (strlen($password) > 72) {
        $errors['password'] = 'Use 72 characters or fewer.';
    }

    return [['name' => $name, 'email' => $email ? strtolower($email) : $email, 'password' => $password], $errors];
}

function validate_login(array $in): array
{
    $errors = [];
    $email = clean_text($in['email'] ?? null);
    if ($email === null || $email === '') {
        $errors['email'] = 'Enter your email address.';
    }
    $password = $in['password'] ?? null;
    if (!is_string($password) || $password === '') {
        $errors['password'] = 'Enter your password.';
    }
    return [['email' => $email ? strtolower($email) : $email, 'password' => $password], $errors];
}
