import { Modal } from '@/components/modals';
import { Button } from '@/components/ui';
import type { Role, SocialAccount, ProjectMember } from '@/types';
import { addProject } from '@/services/api/projects';

interface DiscordRoleReviewModalProps {
    serverName?: string;
    serverID: string;
    platform: string;
    members: SocialAccount[];
    usernames: Record<string, string>;
    roles: Record<string, Role>;
    onBack: () => void;
    onConfirm: () => void;
    onComplete: () => void;
}

async function confirmAssignments(serverName: string, serverID: string, platform: string, members: ProjectMember[], onComplete: () => void) {
    try {
        console.log('Confirming assignments for server:', serverName, 'with members:', members);
        const response = await addProject(serverID, serverName, platform, members);
        console.log('Project added successfully:', response);

        if (response.success) {
            alert('Project added successfully!');
            onComplete();
        }
    } catch (error) {
        console.error('Error adding project:', error);
        alert('Failed to add project. Please try again.');
    }
}

export function DiscordRoleReviewModal({
    serverName,
    serverID,
    platform,
    members,
    usernames,
    roles,
    onBack,
    onConfirm,
    onComplete,
}: DiscordRoleReviewModalProps) {
    return (
        <Modal
            open
            onClose={onBack}
            icon="users"
            iconStyle="solid"
            title="Review member assignments"
            subtitle="Please review the usernames and project roles before confirming."
            maxWidth={680}
            footer={
                <>
                    <Button onClick={onBack}>
                        ← Back to edit
                    </Button>

                    <Button
                        variant="dark"
                        onClick={confirmAssignments.bind(null, serverName ?? 'Unknown Server', serverID, platform, members.map(member => ({ user_name: usernames[member.id], messaging_account_id: member.id, role: roles[member.id] })), onComplete)}
                    >
                        Confirm assignments →
                    </Button>
                </>
            }
        >
            <div className="stack">
                <div className="check-item done">
                    <span className="check-bullet">✓</span>
                    <div>
                        <strong>Ready for confirmation!</strong>
                        <div className="text-sm text-muted">
                            {members.length} members will be added with the following assignments.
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
                                    {roles[member.id] === 'manager'
                                        ? 'Manager'
                                        : 'Member'}
                                </span>
                            </div>
                        );
                    })}
                </div>
            </div>
        </Modal>
    );
}