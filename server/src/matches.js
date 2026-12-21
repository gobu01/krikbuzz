// Static match catalogue. The demo match is driven by the simulator.

export const DEMO = {
  id: 'demo',
  title: 'Chennai Kings vs Mumbai Mariners (Live Demo)',
  format: 'T20',
  oversPerInnings: 20,
  teams: [
    {
      name: 'Chennai Kings',
      short: 'CHK',
      players: [
        'Arjun Rao', 'Karthik Iyer', 'Vikram Nair', 'Sameer Pillai', 'Dhruv Menon', 'Rohan Kulkar',
        'Ishaan Reddy', 'Naveen Das', 'Pranav Shetty', 'Tarun Bose', 'Kabir Sethi',
      ],
    },
    {
      name: 'Mumbai Mariners',
      short: 'MUM',
      players: [
        'Aditya Joshi', 'Rahul Deshpande', 'Yash Malhotra', 'Neel Chavan', 'Siddharth Rane', 'Manav Kapoor',
        'Omkar Patil', 'Harsh Vyas', 'Dev Mehra', 'Ayaan Khan', 'Zubin Irani',
      ],
    },
  ],
};

export const MATCHES = [DEMO];

export function getMatch(id) {
  return MATCHES.find((m) => m.id === id) || null;
}

export function allPlayers(match) {
  return match.teams.flatMap((t) => t.players.map((name) => ({ name, team: t.name })));
}
