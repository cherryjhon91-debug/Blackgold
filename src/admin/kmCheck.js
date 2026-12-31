import { api } from '../lib/api.js';
import { confirmBox } from '../components/ui.jsx';

// Asks before a reading is saved that does not fit with the car's trip before or after this one. True = go on.
export async function kmLooksRight(id, start, end) {
  if (!start && !end) return true;
  const { warnings } = await api(`/bookings/${id}/km-check?start_km=${start || 0}&end_km=${end || 0}`);
  return !warnings.length || confirmBox(`${warnings.join(' ')} Please check the dashboard photo. If your reading is right, save it and ask the Owner or the Manager to correct the other trip.`, { title: 'Check the odometer reading', yes: 'My reading is right' });
}
