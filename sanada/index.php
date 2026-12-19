<?php
// Serve Project Sanada page cleanly without stale static cache on bare /sanada/.
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-cache, must-revalidate');
readfile(__DIR__ . '/index.html');
