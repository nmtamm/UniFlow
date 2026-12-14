import { useEffect, useState, useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Modal } from '@/components/modals';
import { Button } from '@/components/ui';
import { getRoles, clearTempTelegramGroups } from '@/services/api/projects';
import type { SocialAccount, BackendRole } from '@/types';
import { UsernameSearch } from './UsernameSearch';
import { RoleReviewModal } from './RoleReviewModal';

interface TelegramRoleModalProps {
    serverId: string;
    serverName?: string;
    members: SocialAccount[];
    platform: string;
    onClose: () => void;
    onConfirm: (
        members: SocialAccount[],
        roles: Record<string, BackendRole>,
        usernames: Record<string, string>,
    ) => void;
}

export function TelegramRoleModal({
    serverId,
    serverName,
    members,
    platform,
    onClose,
    onConfirm,
}: TelegramRoleModalProps) {
    const [roles, setRoles] = useState<Record<string, BackendRole>>({});
    const [showReview, setShowReview] = useState(false);
    const [showCloseConfirm, setShowCloseConfirm] = useState(false);
    const [isClearing, setIsClearing] = useState(false);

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

    // Check whether more than one member has the manager role.
    const managerCount = Object.values(roles).filter(
        (role) => role?.name?.toLowerCase() === 'manager'
    ).length;

    const hasMultipleManagers = managerCount > 1;

    // Check whether any username is empty.
    const hasEmptyUsernames = members.some(
        (member) => !usernames[member.id]?.trim()
    );

    // Check whether there are no managers assigned.
    const hasNoManagers = managerCount === 0;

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
        hasDuplicateUsernames ||
        hasEmptyUsernames ||
        hasInvalidUsernames ||
        hasNoManagers ||
        hasMultipleManagers;

    const executeCloseAndClear = useCallback(async () => {
        if (isClearing) return;
        setIsClearing(true);
        try {
            await clearTempTelegramGroups(serverId);
            setShowCloseConfirm(false);
            setShowReview(false);
            setUsernames({});
            setUsernameValidity({});
            setRoles({});
            onClose();
        } finally {
            setIsClearing(false);
        }
    }, [isClearing, serverId, onClose]);

    function handleClose() {
        setShowCloseConfirm(true);
    }

    // Allow pressing Enter to confirm discarding progress when the warning modal is open
    useEffect(() => {
        if (!showCloseConfirm) return;

        function handleKeyDown(event: KeyboardEvent) {
            if (event.key === 'Enter') {
                event.preventDefault();
                executeCloseAndClear();
            }
        }

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [showCloseConfirm, executeCloseAndClear]);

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
        <>
            <Modal
                open
                onClose={handleClose}
                icon="users"
                iconStyle="solid"
                title="Confirm member roles"
                subtitle={`Assign project roles to members of ${serverName ?? 'your Telegram group'}.`}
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
                {hasNoManagers && (
                    <div className="form-error">
                        At least one member must be assigned the manager role.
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
                {hasMultipleManagers && (
                    <div className="form-error">
                        Only one member can be assigned the manager role.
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
                                const name = member.name ?? "Unknown";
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
                                            <UsernameSearch memberId={member.id} value={usernames[member.id] ?? ''} onChange={(username) => updateUsername(member.id, username)} onValidChange={(isValid) => updateUsernameValidity(member.id, isValid)} />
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

            {showCloseConfirm && (
                <Modal
                    open
                    onClose={() => !isClearing && setShowCloseConfirm(false)}
                    icon="exclamation-triangle"
                    iconStyle="solid"
                    title="Discard unsaved progress?"
                    subtitle="Your assigned roles and matched usernames will not be saved."
                    maxWidth={440}
                    footer={
                        <>
                            <Button
                                disabled={isClearing}
                                onClick={() => setShowCloseConfirm(false)}
                            >
                                Back to edit
                            </Button>
                            <Button
                                variant="dark"
                                disabled={isClearing}
                                onClick={executeCloseAndClear}
                            >
                                {isClearing ? 'Discarding...' : 'Discard & Exit (Enter)'}
                            </Button>
                        </>
                    }
                >
                    <p className="text-sm text-muted">
                        If you leave now, the temporary Telegram group connection data will be cleared and you will need to start over.
                    </p>
                </Modal>
            )}
        </>
    );
}