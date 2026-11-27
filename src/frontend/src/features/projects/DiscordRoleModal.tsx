import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Modal } from '@/components/modals';
import { Button } from '@/components/ui';
import { discordMembers, getRoles, clearTempDiscordServers } from '@/services/api/projects';
import type { SocialAccount, BackendRole } from '@/types';
import { UsernameSearch } from './UsernameSearch';
import { RoleReviewModal } from './RoleReviewModal';
import { useSession } from '@/hooks/useSession';

interface DiscordRoleModalProps {
    serverId: string;
    serverName?: string;
    platform: string;
    onClose: () => void;
    onConfirm: (
        members: SocialAccount[],
        roles: Record<string, BackendRole>,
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
    const [roles, setRoles] = useState<Record<string, BackendRole>>({});
    const [showReview, setShowReview] = useState(false);
    const membersQuery = useQuery({
        queryKey: ['discord', 'members', serverId],
        queryFn: () => discordMembers('discord', serverId),
        enabled: Boolean(serverId),
    });
    const session = useSession();
    const user_id = session?.session?.member.id;


    const members: SocialAccount[] = membersQuery.data ?? [];
    const [usernames, setUsernames] = useState<Record<string, string>>({});

    function updateUsername(memberId: string, username: string) {
        setUsernames((previous) => ({
            ...previous,
            [memberId]: username,
        }));
    }
    const {
        data: availableRoles = [],
    } = useQuery<BackendRole[]>({
        queryKey: ['roles'],
        queryFn: getRoles,
    });

    // Print BackendRole[]
    useEffect(() => {
        if (availableRoles.length === 0 || members.length === 0) return;

        const defaultRole =
            availableRoles.find(
                role => role.name.toLowerCase() === 'member'
            ) ?? availableRoles[0];

        setRoles(previous => {
            const updated = { ...previous };

            members.forEach(member => {
                if (!updated[member.id]) {
                    updated[member.id] = defaultRole;
                }
            });

            return updated;
        });
    }, [availableRoles, members]);

    function updateRole(memberId: string, role: BackendRole) {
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
        (role) => role?.name?.toLowerCase() === 'manager'
    ).length;

    const hasMultipleAdmins = adminCount > 1;

    // Check whether any username is empty.
    const hasEmptyUsernames = members.some(
        (member) => !usernames[member.id]?.trim()
    );

    // Check whether there are no admins assigned.
    const hasNoAdmins = adminCount === 0;

    const [usernameValidity, setUsernameValidity] = useState<
        Record<string, boolean>
    >({});
    const hasInvalidUsernames = members.some(
        (member) => usernameValidity[member.id] !== true
    );
    function updateUsernameValidity(memberId: string, isValid: boolean) {
        setUsernameValidity((previous) => ({
            ...previous,
            [memberId]: isValid,
        }));
    }

    // Determine whether confirmation is allowed.
    const isConfirmDisabled =
        members.length === 0 ||
        membersQuery.isLoading ||
        hasDuplicateUsernames ||
        hasEmptyUsernames ||
        hasInvalidUsernames ||
        hasNoAdmins ||
        hasMultipleAdmins;

    async function handleClose() {
        onClose();
        setShowReview(false);
        setUsernames({});
        setUsernameValidity({});
        setRoles({});
        if (!user_id) {
            throw new Error('User ID is not available in session');
        }
        await clearTempDiscordServers(user_id);
    }
    if (showReview) {
        return (
            <RoleReviewModal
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
            onClose={handleClose}
            icon="users"
            iconStyle="solid"
            title="Confirm member roles"
            subtitle={`Assign project roles to members of ${serverName ?? 'your Discord server'}.`}
            maxWidth={680}
            footer={
                <>
                    <Button onClick={handleClose}>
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
            {hasInvalidUsernames && (
                <div className="form-error">
                    Please select a username from the dropdown for every member.
                </div>
            )}
            {members.length > 0 && (
                <div className="stack">
                    <div className="check-item done">
                        <span className="check-bullet">✓</span>
                        <div>
                            <strong>UniFlow bot connected!</strong>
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
                                        <UsernameSearch memberId={member.id} value={usernames[member.id] ?? ''} onChange={(username) => updateUsername(member.id, username)}
                                            onValidChange={(isValid) => updateUsernameValidity(member.id, isValid)} />
                                        <select
                                            aria-label={`Role for ${name}`}
                                            value={availableRoles.find(role => role.id === roles[member.id]?.id)?.name ?? ''}
                                            onChange={(e) => {
                                                const selectedRole = availableRoles.find(role => role.name === e.target.value);
                                                if (selectedRole) {
                                                    updateRole(member.id, selectedRole);
                                                }
                                            }}
                                        >
                                            <option value="" disabled>Select role</option>
                                            {availableRoles.map((role) => (
                                                <option key={role.id} value={role.name}>
                                                    {role.name.charAt(0).toUpperCase() + role.name.slice(1)}
                                                </option>
                                            ))}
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