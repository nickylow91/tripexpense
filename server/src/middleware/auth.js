import { getSessionUser } from '../services/auth.js';

export function attachAuth(db, cookieName) {
  return (req, _res, next) => {
    const rawToken = req.cookies?.[cookieName];
    req.user = rawToken ? getSessionUser(db, rawToken) : null;
    next();
  };
}

export function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  return next();
}

export function requireAdmin(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  return next();
}

export function getUserTripAccess(db, user, tripId) {
  const trip = db.prepare('SELECT * FROM trips WHERE id = ?').get(tripId);
  if (!trip) {
    return { trip: null, accessLevel: null, member: null };
  }
  const member = db
    .prepare('SELECT * FROM trip_members WHERE trip_id = ? AND user_id = ?')
    .get(tripId, user.id);

  if (user.role === 'admin') {
    return { trip, accessLevel: 'write', member: member || null };
  }
  if (!member) {
    return { trip, accessLevel: null, member: null };
  }
  return { trip, accessLevel: member.access_level, member };
}

export function requireTripAccess(db, requiredLevel = 'read') {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const tripId = Number(req.params.tripId);
    if (!Number.isInteger(tripId) || tripId <= 0) {
      return res.status(400).json({ error: 'Invalid trip ID' });
    }
    const { trip, accessLevel, member } = getUserTripAccess(db, req.user, tripId);
    if (!trip) {
      return res.status(404).json({ error: 'Trip not found' });
    }
    if (!accessLevel) {
      return res.status(403).json({ error: 'You do not have access to this trip' });
    }
    if (requiredLevel === 'write' && accessLevel !== 'write') {
      return res.status(403).json({ error: 'Read-only access: cannot modify this trip' });
    }
    req.trip = trip;
    req.tripAccessLevel = accessLevel;
    req.tripMember = member;
    return next();
  };
}
