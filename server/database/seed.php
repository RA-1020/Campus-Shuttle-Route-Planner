<?php
/*
 * Resets database/campus.sqlite and loads the sample data.
 * Usage: php database/seed.php
 */

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require dirname(__DIR__) . '/src/seeder.php';

$path = getenv('SHUTTLE_DB') ?: __DIR__ . '/campus.sqlite';
if (file_exists($path)) {
    unlink($path);
}

$pdo = new PDO('sqlite:' . $path, null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$pdo->exec('PRAGMA foreign_keys = ON');
$counts = seed_database($pdo);

printf(
    "Seeded %s: %d stops, %d routes, %d service days.\n",
    basename($path), $counts['stops'], $counts['routes'], $counts['days']
);
