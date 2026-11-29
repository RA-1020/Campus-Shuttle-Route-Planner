<?php
/*
 * GET: current user and CSRF token.
 * POST {"action": "register" | "login" | "logout", ...} with the X-CSRF-Token header.
 */

declare(strict_types=1);

require dirname(__DIR__, 2) . '/src/bootstrap.php';
api_guard();
allow_methods(['GET', 'POST']);
start_session();

const MAX_FAILED_LOGINS = 5;
const LOCKOUT_SECONDS = 60;

function user_json(array $user): array
{
    return ['id' => (int) $user['id'], 'name' => $user['name'], 'email' => $user['email']];
}

// Signs the user in: new session id (stops session fixation) and a new token.
function sign_in(array $user, int $status): never
{
    session_regenerate_id(true);
    $_SESSION['user_id'] = (int) $user['id'];
    unset($_SESSION['failed_logins'], $_SESSION['locked_until']);
    json_response($status, ['user' => user_json($user), 'csrfToken' => rotate_csrf_token()]);
}

if (request_method() === 'GET') {
    $user = current_user();
    json_response(200, ['user' => $user ? user_json($user) : null, 'csrfToken' => csrf_token()]);
}

require_csrf();
$body = read_json_body();
$action = $body['action'] ?? null;

if ($action === 'register') {
    [$clean, $errors] = validate_registration($body);
    if ($errors) {
        json_error(422, 'Check the highlighted fields.', $errors);
    }

    $exists = db()->prepare('SELECT 1 FROM users WHERE email = ?');
    $exists->execute([$clean['email']]);
    if ($exists->fetchColumn()) {
        json_error(409, 'An account with that email already exists. Sign in instead.', [
            'email' => 'This email is already registered.',
        ]);
    }

    $insert = db()->prepare('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)');
    $insert->execute([$clean['name'], $clean['email'], password_hash($clean['password'], PASSWORD_DEFAULT)]);

    sign_in(['id' => db()->lastInsertId(), 'name' => $clean['name'], 'email' => $clean['email']], 201);
}

if ($action === 'login') {
    if (($_SESSION['locked_until'] ?? 0) > time()) {
        json_error(429, 'Too many attempts. Wait a minute and try again.');
    }

    [$clean, $errors] = validate_login($body);
    if ($errors) {
        json_error(422, 'Check the highlighted fields.', $errors);
    }

    $find = db()->prepare('SELECT id, name, email, password_hash FROM users WHERE email = ?');
    $find->execute([$clean['email']]);
    $user = $find->fetch();

    if (!$user || !password_verify($clean['password'], $user['password_hash'])) {
        $_SESSION['failed_logins'] = ($_SESSION['failed_logins'] ?? 0) + 1;
        if ($_SESSION['failed_logins'] >= MAX_FAILED_LOGINS) {
            $_SESSION['locked_until'] = time() + LOCKOUT_SECONDS;
            $_SESSION['failed_logins'] = 0;
        }
        // Same message either way, so the form does not reveal which emails exist.
        json_error(401, 'That email and password do not match an account.');
    }

    sign_in($user, 200);
}

if ($action === 'logout') {
    $_SESSION = [];
    session_regenerate_id(true);
    json_response(200, ['user' => null, 'csrfToken' => rotate_csrf_token()]);
}

json_error(400, 'Unknown action. Use register, login or logout.');
