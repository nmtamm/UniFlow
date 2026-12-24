import { Topbar } from '@/components/layout';
import { ChangePasswordForm, DeleteAccountPanel, ProfileCard } from '@/features/account';

export function AccountPage() {
  return (
    <div className="page">
      <Topbar title="Account" />
      <div className="page-body narrow">
        <div className="account-grid">
          <ProfileCard />
          <ChangePasswordForm />
        </div>
        <DeleteAccountPanel />
      </div>
    </div>
  );
}
