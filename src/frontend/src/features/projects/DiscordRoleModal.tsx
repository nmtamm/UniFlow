import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Modal } from '@/components/modals';
import { Button } from '@/components/ui';
import { discordMembers } from '@/services/api/projects';
import type { Role, SocialAccount } from '@/types';
import { UsernameSearch } from './UsernameSearch';
import { DiscordRoleReviewModal } from './DiscordRoleReviewModal';


interface DiscordRoleModalProps {
    serverId: string;
    serverName?: string;
    platform: string;
    onClose: () => void;
    onConfirm: (
        members: SocialAccount[],
        roles: Record<string, Role>,
        usernames: Record<string, string>,
    ) => void;
}

export function DiscordRoleModal({
    serverId,
    serverName,
    platform,
    onClose,
    onConfirm,
}: DiscordRoleModalProps) {
    const [roles, setRoles] = useState<Record<string, Role>>({});
    const [showReview, setShowReview] = useState(false);
    const membersQuery = useQuery({
        queryKey: ['discord', 'members', serverId],
        queryFn: () => discordMembers('discord', serverId),
        enabled: Boolean(serverId),
    });

    const members: SocialAccount[] = membersQuery.data ?? [];
    const [usernames, setUsernames] = useState<Record<string, string>>({});

    function updateUsername(memberId: string, username: string) {
        setUsernames((previous) => ({
            ...previous,
            [memberId]: username,
        }));
    }
    // Wait until the user pauses typing before querying the backend.

    // Initialize every member with the default Member role.
    useEffect(() => {
        if (membersQuery.data) {
            setRoles(
                Object.fromEntries(
                    membersQuery.data.map((member: SocialAccount) => [
                        member.id,
                        'member',
                    ])
                )
            );
        }
    }, [membersQuery.data]);

    function updateRole(memberId: string, role: Role) {
        setRoles((previous) => ({
            ...previous,
            [memberId]: role,
        }));
    }
    // Check whether usernames are duplicated.
    const usernameValues = Object.values(usernames)
        .map((username) => username.trim().toLowerCase())
        .filter(Boolean);

    const hasDuplicateUsernames =
        new Set(usernameValues).size !== usernameValues.length;

    // Check whether more than one member has the admin role.
    const adminCount = Object.values(roles).filter(
        (role) => role === 'manager'
    ).length;

    const hasMultipleAdmins = adminCount > 1;
    // Check whether any username is empty.
    const hasEmptyUsernames = members.some(
        (member) => !usernames[member.id]?.trim()
    );
    const hasNoAdmins = adminCount === 0;

    // Determine whether confirmation is allowed.
    const isConfirmDisabled =
        members.length === 0 ||
        membersQuery.isLoading ||
        hasDuplicateUsernames ||
        hasEmptyUsernames ||
        hasNoAdmins ||
        hasMultipleAdmins;
    if (showReview) {
        return (
            <DiscordRoleReviewModal
                serverName={serverName}
                serverID={serverId}
                platform={platform}
                members={members}
                usernames={usernames}
                roles={roles}
                onBack={() => setShowReview(false)}
                onConfirm={() => onConfirm(members, roles, usernames)}
                onComplete={onClose}
            />
        );
    }
    return (
        <Modal
            open
            onClose={onClose}
            icon="users"
            iconStyle="solid"
            title="Confirm Discord member roles"
            subtitle={`Assign project roles to members of ${serverName ?? 'your Discord server'}.`}
            maxWidth={680}
            footer={
                <>
                    <Button onClick={onClose}>
                        Cancel
                    </Button>

                    <Button
                        variant="dark"
                        disabled={isConfirmDisabled}
                        onClick={() => setShowReview(true)}
                    >
                        Review assignments →
                    </Button>
                </>
            }
        >
            {membersQuery.isLoading && (
                <div className="text-muted">
                    Loading Discord members...
                </div>
            )}

            {membersQuery.error && (
                <div className="form-error">
                    {membersQuery.error.message || 'Failed to retrieve Discord members.'}
                </div>
            )}

            {membersQuery.data && members.length === 0 && (
                <div className="text-muted">
                    No members found in this Discord server.
                </div>
            )}
            {hasNoAdmins && (
                <div className="form-error">
                    At least one member must be assigned the admin role.
                </div>
            )}
            {hasDuplicateUsernames && (
                <div className="form-error">
                    Each member must have a unique username.
                </div>
            )}
            {hasEmptyUsernames && (
                <div className="form-error">
                    All members must have a username.
                </div>
            )}
            {hasMultipleAdmins && (
                <div className="form-error">
                    Only one member can be assigned the admin role.
                </div>
            )}
            {members.length > 0 && (
                <div className="stack">
                    <div className="check-item done">
                        <span className="check-bullet">✓</span>
                        <div>
                            <strong>Discord bot connected!</strong>
                            <div className="text-sm text-muted">
                                {members.length} members retrieved.
                                Please assign their project roles.
                            </div>
                        </div>
                    </div>

                    <div className="stack-sm">
                        {members.map((member) => {
                            const name =
                                member.name ?? "Unknown";

                            // Add all roles of member to a string to display in the UI
                            const memberRoles = member.roles?.join(', ') ?? 'No roles';

                            return (
                                <div
                                    key={member.id}
                                    className="participant-row"
                                    style={{ display: 'flex', alignItems: 'center', gap: '10px' }}
                                >
                                    <div>
                                        <div className="participant-name">
                                            {name}
                                        </div>
                                        <div className="text-muted" style={{ fontSize: 11 }}>
                                            {memberRoles}
                                        </div>
                                    </div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginLeft: 'auto', justifyContent: 'flex-end' }}>
                                        <UsernameSearch memberId={member.id} value={usernames[member.id] ?? ''} onChange={(username) => updateUsername(member.id, username)} />
                                        <select
                                            aria-label={`Role for ${name}`}
                                            value={roles[member.id] ?? 'member'}
                                            onChange={(e) =>
                                                updateRole(
                                                    member.id,
                                                    e.target.value as Role
                                                )
                                            }
                                        >
                                            <option value="manager">
                                                Manager (Project lead)
                                            </option>
                                            <option value="member">
                                                Member
                                            </option>
                                        </select>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}
        </Modal>
    );
}