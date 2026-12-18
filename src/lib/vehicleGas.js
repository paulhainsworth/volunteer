// The club pays the gas back only for these two vehicles.
export const vehicleGasNote = 'The club reimburses gas for this vehicle.';

export function reimbursesVehicleGas(role) {
  const name = role?.name || '';
  if (/\bsag\b/i.test(name)) return true;
  return /\bfull[- ]race\b/i.test(name) && /\bfollow[\s-]?cars?\b/i.test(name);
}
