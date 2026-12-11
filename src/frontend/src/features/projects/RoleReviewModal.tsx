import { useState } from 'react';
import { Modal } from '@/components/modals';
import { Button } from '@/components/ui';
import type { SocialAccount, ProjectMember, BackendRole } from '@/types';
import { addProject } from '@/services/api/projects';
import { useSession } from "@/hooks/useSession"

interface RoleReviewModalProps {
    serverName?: string;
    serverID: string;
    platform: string;
    members: SocialAccount[];
    usernames: Record<string, string>;
    roles: Record<string, BackendRole>;
    onBack: () => void;
    onConfirm?: () => void | Promise<void>;
    onComplete: () => void;
    saveToExistingProject?: boolean;
    isSaving?: boolean;
}

export function RoleReviewModal({
    serverName,
    serverID,
    platform,
    members,
    usernames,
    roles,
    onBack,
    onConfirm,
    onComplete,
    saveToExistingProject = false,
    isSaving = false,
}: RoleReviewModalProps) {
    const [error, setError] = useState<string | null>(null);
    const { session } = useSession();
    const userId = session?.member.id ?? 0;
    if (!userId) {
        throw new Error('User ID is not available in session');
    }
    async function confirm() {
        setError(null);
        try {
            if (saveToExistingProject) {
                if (!onConfirm) {
                    throw new Error('The project-member save handler is unavailable.');
                }
                await onConfirm();
                onComplete();
                return;
            }

            const assignments: ProjectMember[] = members.map((member) => ({
                user_name: usernames[member.id].trim(),
                messaging_account_id: String(member.id),
                role: roles[member.id].id,
            }));
            await addProject(serverID, serverName ?? 'Unknown Server', platform, assignments, userId);
            alert('Project added successfully!');
            onComplete();
            window.location.reload();
        } catch (saveError) {
            setError(
                saveError instanceof Error
                    ? saveError.message
                    : 'Could not save these member assignments.',
            );
        }
    }

    return (
        <Modal
            open
            onClose={onBack}
            closeDisabled={isSaving}
            icon="users"
            iconStyle="solid"
            title="Review member assignments"
            subtitle="Please review the usernames and project roles before confirming."
            maxWidth={680}
            footer={
                <>
                    <Button onClick={onBack} disabled={isSaving}>
                        ← Back to edit
                    </Button>

                    <Button
                        variant="dark"
                        disabled={isSaving}
                        onClick={() => void confirm()}
                    >
                        {isSaving ? 'Adding members…' : 'Confirm assignments →'}
                    </Button>
                </>
            }
        >
            {error && (
                <p className="form-error" role="alert">
                    {error}
                </p>
            )}
            <div className="stack">
                <div className="check-item done">
                    <span className="check-bullet">✓</span>
                    <div>
                        <strong>Ready for confirmation!</strong>
                        <div className="text-sm text-muted">
                            {members.length} {members.length === 1 ? 'member' : 'members'} will be
                            added with the following assignments.
                        </div>
                    </div>
                </div>

                <div className="stack-sm">
                    {members.map((member) => {
                        const name =
                            member.name ?? "Unknown"
                        return (
                            <div
                                key={member.id}
                                className="participant-row"
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: '16px',
                                }}
                            >
                                <div>
                                    <div className="participant-name">
                                        {usernames[member.id]}
                                    </div>

                                    <div className="text-sm text-muted">
                                        @{name}
                                    </div>
                                </div>

                                <span className="role-badge">
                                    {roles[member.id].name}
                                </span>
                            </div>
                        );
                    })}
                </div>
            </div>
        </Modal>
    );
}