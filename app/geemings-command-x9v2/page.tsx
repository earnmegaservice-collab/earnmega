'use client';
import SupremeAdminGate from '../../components/SupremeAdminGate';
import GodModeCommandCenter from '../../components/GodModeCommandCenter';
import RelayInbox from '../../components/admin/RelayInbox';

export default function GEEMINGS_COMMAND() {
  return (
    <SupremeAdminGate>
      <GodModeCommandCenter />
      <RelayInbox />
    </SupremeAdminGate>
  );
}
