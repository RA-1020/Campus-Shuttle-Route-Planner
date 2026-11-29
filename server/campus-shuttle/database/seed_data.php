<?php
// Sample data: 28 stops, 5 shuttle routes and 2 service days. Not official NUST data.

return [
  'settings' => [
    'transferMinutes' => '2',
    'maxWaitMinutes' => '20',
    'layoverMinutes' => '2',
    'walkMinutesPerUnit' => '0.065', // straight-line distance x 1.3 for paths that bend
    'lookBackMinutes' => '90',
    'maxOptions' => '3',
    'serviceStart' => '06:00',
    'serviceEnd' => '23:00',
  ],

  // id, name, kind, x, y, label side, map name, extra label, extra side
  'stops' => [
    ['gate1', 'Gate 1', 'gate', 947, 396, 'n', null, null, null],
    ['gate2', 'Gate 2', 'gate', 22, 20, 'sl', null, null, null],
    ['adm', 'Admin Block', 'facility', 266, 192, 'n', null, null, null],
    ['asab', 'ASAB', 'academic', 390, 161, 'n', null, null, null],
    ['iese', 'IESE', 'academic', 534, 205, 'n', null, null, null],
    ['scme', 'SCME', 'academic', 704, 227, 'n', null, null, null],
    ['conc1', 'Concordia 1', 'facility', 573, 262, 'e', null, null, null],
    ['igis', 'IGIS & SADA', 'academic', 323, 275, 'e', null, null, null],
    ['nbs', 'NBS & S3H', 'academic', 416, 419, 'e', null, null, null],
    ['office', 'Main Office', 'facility', 458, 486, 'e', null, null, null],
    ['fatima', 'Fatima Hostel', 'hostel', 594, 346, 'w', 'Fatima', null, null],
    ['ayesha', 'Ayesha & Khadija', 'hostel', 596, 387, 'se', null, null, null],
    ['maryam', 'Maryam Block', 'hostel', 573, 509, 'e', 'Maryam', null, null],
    ['nstp', 'NSTP', 'facility', 717, 392, 'n', null, null, null],
    ['conc3', 'Concordia 3', 'facility', 518, 581, 'se', null, null, null],
    ['lib', 'Central Library', 'facility', 422, 610, 'sw', null, null, null],
    ['seecs', 'SEECS', 'academic', 298, 490, 'e', null, null, null],
    ['conc2', 'Concordia 2', 'facility', 246, 405, 'ne', null, null, null],
    ['rumi', 'Old Rumi Blocks', 'hostel', 165, 366, 'ne', 'Old Rumi blocks', null, null],
    ['exam', 'Exam Hall', 'facility', 61, 368, 'n', null, null, null],
    ['scee', 'SCEE (NICE)', 'academic', 152, 410, 'w', 'SCEE', null, null],
    ['zakaria', 'Zakaria, Rehmat & Razi', 'hostel', 152, 474, 'w', 'Zakaria,|Rehmat, Razi', null, null],
    ['hajveri', 'Hajveri, Ghazali & Beruni', 'hostel', 152, 528, 'w', 'Hajveri', 'Ghazali,|Beruni', 'ne'],
    ['liaquat', 'Liaquat Hostel', 'hostel', 195, 554, 's', 'Liaquat', null, null],
    ['attar', 'Attar Hostels', 'hostel', 240, 547, 'se', 'Attar', null, null],
    ['smme', 'SMME & SNS', 'academic', 152, 750, 's', null, null, null],
    ['sports', 'Sports Complex', 'facility', 486, 750, 's', null, null, null],
    ['medical', 'Medical Centre', 'facility', 724, 614, 'e', null, null, null],
  ],

  'routes' => [
    [
      'id' => 'ring', 'name' => 'Ring Road', 'color' => '#D93A2B',
      'loop' => true, 'lap' => 20,
      'shuttles' => 6, 'peak_shuttles' => 8, 'seats' => 10,
      'stops' => [['adm', 0], ['asab', 2], ['iese', 4], ['conc1', 5], ['fatima', 6], ['ayesha', 7], ['maryam', 9], ['conc3', 10], ['lib', 12], ['seecs', 14], ['conc2', 16], ['rumi', 17]],
      'path' => ['adm', [333, 168], 'asab', [461, 165], 'iese', 'conc1', [588, 307], 'fatima', 'ayesha', [590, 448], 'maryam', [547, 554], 'conc3', [480, 602], 'lib', [378, 590], [333, 550], 'seecs', [276, 430], 'conc2', [205, 384], 'rumi', [161, 326], [170, 269], [211, 221]],
    ],
    [
      'id' => 'scholars', 'name' => 'Scholars Avenue', 'color' => '#E07B00',
      'loop' => false, 'lap' => null,
      'shuttles' => 3, 'peak_shuttles' => 4, 'seats' => 10,
      'stops' => [['gate2', 0], ['adm', 4], ['igis', 5], ['nbs', 7], ['office', 9], ['sports', 12]],
      'path' => ['gate2', [90, 19], [138, 54], 'adm', 'igis', 'nbs', 'office', [477, 605], 'sports'],
    ],
    [
      'id' => 'luqman', 'name' => 'Luqman Avenue', 'color' => '#0A7EA4',
      'loop' => false, 'lap' => null,
      'shuttles' => 2, 'peak_shuttles' => 3, 'seats' => 10,
      'stops' => [['gate1', 0], ['nstp', 3], ['ayesha', 5], ['conc1', 6], ['scme', 8]],
      'path' => ['gate1', 'nstp', 'ayesha', [588, 385], [586, 346], [579, 307], [564, 266], 'conc1', [621, 230], 'scme'],
    ],
    [
      'id' => 'west', 'name' => 'West Hostels', 'color' => '#1F8A4C',
      'loop' => false, 'lap' => null,
      'shuttles' => 2, 'peak_shuttles' => 3, 'seats' => 10,
      // Ends at Attar: the road from Attar over NUST Lake to SEECS is closed.
      'stops' => [['exam', 0], ['rumi', 2], ['scee', 3], ['zakaria', 4], ['hajveri', 5], ['liaquat', 6], ['attar', 7]],
      'path' => ['exam', 'rumi', [152, 378], 'scee', 'zakaria', 'hajveri', [152, 558], 'liaquat', 'attar'],
    ],
    [
      'id' => 'lake', 'name' => 'Lake Road', 'color' => '#D14D72',
      'loop' => false, 'lap' => null,
      'shuttles' => 3, 'peak_shuttles' => 4, 'seats' => 10,
      'stops' => [['hajveri', 0], ['smme', 3], ['sports', 7], ['medical', 11], ['nstp', 14]],
      'path' => ['hajveri', [152, 558], 'smme', 'sports', [724, 750], 'medical', [720, 582], 'nstp'],
    ],
  ],

  // day => label, first shuttle, last shuttle, peaks [from, to, main flow], pauses [from, to]
  'service' => [
    'weekday' => [
      'label' => 'Monday to Thursday', 'first' => '07:30', 'last' => '17:00',
      'peaks' => [['08:00', '09:00', 'class'], ['13:00', '13:30', 'hostel'], ['13:30', '14:00', 'class'], ['16:30', '17:15', 'hostel']],
      'pauses' => [],
    ],
    'friday' => [
      'label' => 'Friday', 'first' => '07:30', 'last' => '17:00',
      'peaks' => [['08:00', '09:00', 'class'], ['16:30', '17:15', 'hostel']],
      'pauses' => [['13:00', '14:00']],
    ],
  ],
];
